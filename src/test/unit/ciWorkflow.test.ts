import { existsSync, readdirSync, readFileSync } from 'fs';
import { load } from 'js-yaml';
import { resolve } from 'path';
import { describe, expect, it } from 'vitest';

/**
 * `.github/workflows/ci.yml`, and every other workflow file for what holds for each. GitHub Actions can be neither
 * run nor read from here, so this is the local check that the files stay valid YAML, that CI keeps its triggers,
 * runs the gate, the extension tests, the keybinding probe and the suite on the oldest VS Code, and that no job hangs or
 * calls an npm script that does not exist.
 */

interface Step {
	name?: string;
	uses?: string;
	run?: string;
	with?: Record<string, string>;
	'continue-on-error'?: boolean | string;
	if?: string;
}

/** Any job of any workflow file: what these specs read in each. */
interface AnyJob {
	uses?: string;
	steps?: Step[];
	'timeout-minutes'?: number;
}

interface Job extends AnyJob {
	'runs-on': string;
	strategy: { matrix: { 'node-version': number[] } };
	'timeout-minutes': number;
	steps: Step[];
}

interface Concurrency {
	group: string;
	'cancel-in-progress': boolean;
}

/** Any workflow file: its jobs, whichever file they are in. */
interface AnyWorkflow {
	jobs: Record<string, AnyJob>;
}

/** `ci.yml`, as these specs read it. */
interface Workflow extends AnyWorkflow {
	on: Record<string, unknown>;
	concurrency: Concurrency;
	jobs: Record<string, Job>;
}

// __dirname = <repo>/src/test/unit when vitest runs the TypeScript sources.
const root = resolve(__dirname, '..', '..', '..');
const read = (file: string): string => readFileSync(resolve(root, file), 'utf8');

/** Every `*.yml` and `*.yaml` of a directory of workflow files, parsed. */
const workflowsIn = (dir: string): [string, AnyWorkflow][] =>
	readdirSync(dir)
		.filter((file) => /\.ya?ml$/.test(file))
		.map((file) => [file, load(readFileSync(resolve(dir, file), 'utf8')) as AnyWorkflow]);

// Every workflow file, not only the one these specs know by name: a job of a second file hangs and calls npm scripts too.
const workflows = workflowsIn(resolve(root, '.github/workflows'));

const workflow = load(read('.github/workflows/ci.yml')) as Workflow;
const { scripts } = JSON.parse(read('package.json')) as { scripts: Record<string, string> };

const job = workflow.jobs.ci;
const commands = job.steps.map((step) => step.run).filter((run): run is string => run !== undefined);
const stepIndex = (predicate: (step: Step) => boolean | undefined): number => job.steps.findIndex(predicate);

/** The npm scripts the `run` steps of a job call. */
const npmScripts = (job: AnyJob): string[] =>
	(job.steps ?? []).flatMap((step) => [...(step.run ?? '').matchAll(/npm run ([\w:-]+)/g)].map((match) => match[1]));

/**
 * Fails unless `job` declares a timeout shorter than GitHub's default of 360 minutes: no hang in it may cost the six
 * hours. A job that only calls a reusable workflow (`uses`) takes no `timeout-minutes`; the jobs it calls carry their own.
 */
const expectBoundedTimeout = (job: AnyJob, where: string): void => {
	if (job.uses !== undefined) {
		return;
	}
	expect(job, where).toHaveProperty('timeout-minutes');
	expect(job['timeout-minutes'], where).toBeGreaterThan(0);
	expect(job['timeout-minutes'], where).toBeLessThan(360);
};

describe('workflow files (.github/workflows)', () => {
	// What holds for every job, whichever file it is in; what CI does is read from its file below.

	it('give every job that runs steps a timeout shorter than the default of 360 minutes', () => {
		for (const [file, { jobs }] of workflows) {
			for (const [name, job] of Object.entries(jobs)) {
				expectBoundedTimeout(job, `${file}: ${name}`);
			}
		}
	});

	it('call npm scripts that exist in package.json, in every job', () => {
		// A name that does not exist fails the job when it reaches the step, on GitHub alone.
		for (const [file, { jobs }] of workflows) {
			for (const [name, job] of Object.entries(jobs)) {
				for (const script of npmScripts(job)) {
					expect(scripts, `${file}: ${name}: npm run ${script}`).toHaveProperty(script);
				}
			}
		}
	});
});

describe('CI workflow (.github/workflows/ci.yml)', () => {
	it('triggers on every push and pull request, without branch filters', () => {
		// A YAML 1.1 parser would read the unquoted `on` key as the boolean `true`.
		expect(workflow.on).toEqual(expect.objectContaining({ push: null, pull_request: null }));
	});

	it('installs from the lockfile on a Linux runner, on every supported Node version', () => {
		// @vscode/test-electron 3.x needs Node >= 22; 24 is the current LTS line.
		expect(job['runs-on']).toBe('ubuntu-latest');
		expect(job.strategy.matrix['node-version']).toEqual([22, 24]);
		const setup = job.steps.find((step) => step.uses?.startsWith('actions/setup-node'));
		expect(setup?.with?.['node-version']).toBe('${{ matrix.node-version }}');
		expect(commands).toContain('npm ci');
	});

	it('runs the local gate, then the extension tests on a virtual display', () => {
		const gate = commands.indexOf('npm run check');
		const tests = commands.indexOf('xvfb-run -a npm run test:ext');
		expect(gate).toBeGreaterThan(-1);
		expect(tests).toBeGreaterThan(gate);
	});

	it('runs the keybinding probe after the extension tests, and lets it fail the job', () => {
		// `scripts/test/keybinding.test.js` reuses the VS Code build the tests left in .vscode-test, so it runs after them.
		// On Linux it is the only run that measures the `key` half of a chord. A path that does not exist fails the job
		// when it reaches the step, on GitHub alone.
		const tests = commands.indexOf('xvfb-run -a npm run test:ext');
		const probe = commands.indexOf('xvfb-run -a node scripts/test/keybinding.test.js');
		expect(tests).toBeGreaterThan(-1);
		expect(probe).toBeGreaterThan(tests);
		expect(existsSync(resolve(root, 'scripts/test/keybinding.test.js'))).toBe(true);
		// Either would let a bound key through: a step that cannot fail the job, or that never runs, measures nothing.
		const step = job.steps[stepIndex((candidate) => candidate.run === 'xvfb-run -a node scripts/test/keybinding.test.js')];
		expect(step).not.toHaveProperty('continue-on-error');
		expect(step).not.toHaveProperty('if');
	});

	it('runs the suite on the oldest VS Code after the keybinding probe, and lets it fail the job', () => {
		// `npm run test:ext:floor` downloads a second VS Code — the oldest `engines.vscode` admits, 1.74.0 — into .vscode-test as
		// well, and runs the same suite on it: `npm run check` compiles against that version's API alone, and the step above runs
		// the newest release. It runs after the other two: a failed step skips those after it, and a floor that does not pass on
		// a runner must not hide what the extension tests and the probe found there. A script that does not exist fails the job
		// when it reaches the step, on GitHub alone.
		const probe = commands.indexOf('xvfb-run -a node scripts/test/keybinding.test.js');
		const floor = commands.indexOf('xvfb-run -a npm run test:ext:floor');
		expect(probe).toBeGreaterThan(-1);
		expect(floor).toBeGreaterThan(probe);
		// Either would let a broken floor through: a step that cannot fail the job, or that never runs.
		const step = job.steps[stepIndex((candidate) => candidate.run === 'xvfb-run -a npm run test:ext:floor')];
		expect(step).not.toHaveProperty('continue-on-error');
		expect(step).not.toHaveProperty('if');
	});

	it('restores the VS Code build before the tests and saves a fresh snapshot after them', () => {
		const cache = stepIndex((step) => step.uses?.startsWith('actions/cache'));
		const tests = stepIndex((step) => step.run?.startsWith('xvfb-run -a npm run test:ext'));
		expect(cache).toBeGreaterThan(-1);
		expect(cache).toBeLessThan(tests);

		expect(job.steps[cache].with?.path).toBe('.vscode-test');
		// A per-run key never exists yet, so no existing entry skips the save: a job that succeeded
		// caches its newer VS Code build; the prefix restores the previous run's snapshot first.
		expect(job.steps[cache].with?.key).toContain('-${{ github.run_id }}');
		expect(job.steps[cache].with?.['restore-keys']).toContain('vscode-test-${{ runner.os }}-');
	});

	it('only calls npm scripts that exist in package.json', () => {
		const called = npmScripts(job);
		expect(called).toEqual(expect.arrayContaining(['check', 'test:ext', 'test:ext:floor']));
		for (const script of called) {
			expect(scripts, `npm run ${script}`).toHaveProperty(script);
		}
	});

	it('gives up on a job after 30 minutes', () => {
		// Several times what the job takes, the two VS Code downloads being its longest steps. Without the limit a hung
		// download or launch costs the six hours GitHub allows by default.
		expect(job['timeout-minutes']).toBe(30);
	});

	it('lets a newer push cancel the run of the same ref instead of running beside it', () => {
		// The group names the workflow and the ref, so a branch, a tag or a pull request cancels the runs of that
		// ref only, never those of another.
		expect(workflow.concurrency.group).toBe('${{ github.workflow }}-${{ github.ref }}');
		expect(workflow.concurrency['cancel-in-progress']).toBe(true);
	});
});
