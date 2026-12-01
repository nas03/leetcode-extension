import { existsSync, readdirSync, readFileSync } from 'fs';
import { load } from 'js-yaml';
import { resolve } from 'path';
import { describe, expect, it } from 'vitest';

/**
 * `.github/workflows/ci.yml`, and every other workflow file for what holds for each. GitHub Actions can be neither
 * run nor read from here, so this is the local check that the files stay valid YAML, that CI keeps its triggers,
 * runs the gate, the extension tests and the keybinding probe, in a job of its own the suite on the oldest VS Code and in a
 * third the keybinding probe on Windows, and that no job hangs, calls an npm script that does not exist or runs a step before its checkout.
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
	needs?: string | string[];
	if?: string;
	'continue-on-error'?: boolean | string;
	strategy?: unknown;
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
	jobs: {
		ci: Job;
		floor: AnyJob & { 'runs-on': string; steps: Step[] };
		windows: AnyJob & { 'runs-on': string; steps: Step[] };
	};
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
const floor = workflow.jobs.floor;
const floorCommands = floor.steps.map((step) => step.run).filter((run): run is string => run !== undefined);
const floorIndex = (predicate: (step: Step) => boolean | undefined): number => floor.steps.findIndex(predicate);
const windows = workflow.jobs.windows;
const windowsCommands = windows.steps.map((step) => step.run).filter((run): run is string => run !== undefined);
const windowsIndex = (predicate: (step: Step) => boolean | undefined): number => windows.steps.findIndex(predicate);

/** The `restore-keys` of a cache step as the one prefix it is: the step restores the newest entry whose key starts with it. */
const restorePrefix = (cache: Step): string => (cache.with?.['restore-keys'] ?? '').trim();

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

/**
 * The jobs of `workflows` that do not start with a checkout — `actions/checkout`, at whatever version —, each as `<file>: <job>`:
 * one with no step at all is among them. A job that only calls a reusable workflow (`uses`) takes no steps, and is not: the
 * workflow it calls checks out for itself.
 */
const withoutCheckout = (workflows: [string, AnyWorkflow][]): string[] =>
	workflows.flatMap(([file, { jobs }]) =>
		Object.entries(jobs)
			.filter(([, job]) => job.uses === undefined && !job.steps?.[0]?.uses?.startsWith('actions/checkout'))
			.map(([name]) => `${file}: ${name}`));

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

	it('start every job that runs steps with a checkout, before anything else', () => {
		// The step removed, the job has no file of the repository: `npm ci` finds no lockfile, on GitHub alone, and no other
		// spec turns red. Which jobs those are is `withoutCheckout`'s to say, held by the describe below.
		expect(withoutCheckout(workflows)).toEqual([]);
	});
});

describe('which jobs are named as starting without a checkout', () => {
	const checkout: Step = { uses: 'actions/checkout@v4' };
	const setup: Step = { uses: 'actions/setup-node@v4' };
	// The jobs of a workflow file as js-yaml gives them, and what is named of them.
	const cases: [string, Record<string, AnyJob>, string[]][] = [
		['a job that starts with the checkout is not named', { ci: { steps: [checkout, setup] } }, []],
		[
			'a job that starts with a checkout at another version is not named',
			{ ci: { steps: [{ uses: 'actions/checkout@v6' }] } },
			[],
		],
		['a job whose checkout comes second is named', { ci: { steps: [setup, checkout] } }, ['ci.yml: ci']],
		[
			'a job with a checkout of another owner in the first place is named',
			{ ci: { steps: [{ uses: 'someone/checkout@v4' }] } },
			['ci.yml: ci'],
		],
		['a job without a checkout is named', { ci: { steps: [setup, { run: 'npm ci' }] } }, ['ci.yml: ci']],
		['a job with no step and no reusable workflow to call is named', { ci: {} }, ['ci.yml: ci']],
		['a job that only calls a reusable workflow is not named', { called: { uses: './.github/workflows/other.yml' } }, []],
	];

	it.each(cases)('%s', (_, jobs, named) => {
		expect(withoutCheckout([['ci.yml', { jobs }]])).toEqual(named);
	});

	it('names each with its file, of whichever file it is in', () => {
		const files: [string, AnyWorkflow][] = [
			['ci.yml', { jobs: { ci: { steps: [checkout] }, called: { uses: './.github/workflows/other.yml' } } }],
			['other.yml', { jobs: { ci: { steps: [checkout] }, again: { steps: [setup] } } }],
		];
		expect(withoutCheckout(files)).toEqual(['other.yml: again']);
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

	it('runs the suite on the oldest VS Code in a job of its own, once per run, which no other job can skip', () => {
		// `npm run test:ext:floor` downloads the oldest VS Code `engines.vscode` admits — 1.74.0 — and runs the same suite on it:
		// `npm run check` compiles against that version's API alone, and the extension tests run the newest release. A job of its
		// own (INFRA-9b, a human's decision): in the matrix job it ran once per Node version, although the suite runs on that VS
		// Code's own Node either way, and a failed keybinding probe skipped it (the first CI run, 2026-11-30).
		expect(commands).not.toContain('xvfb-run -a npm run test:ext:floor');
		expect(floor['runs-on']).toBe('ubuntu-latest');
		expect(floor).not.toHaveProperty('strategy');
		const setup = floor.steps.find((step) => step.uses?.startsWith('actions/setup-node'));
		expect(setup?.with?.['node-version']).toBe(22);
		// Any of these would let a broken floor through or tie it to another job: one that waits for another job is skipped
		// when that one fails; one that cannot fail the run, or never runs, measures nothing.
		expect(floor).not.toHaveProperty('needs');
		expect(floor).not.toHaveProperty('if');
		expect(floor).not.toHaveProperty('continue-on-error');
		const install = floorCommands.indexOf('npm ci');
		const compile = floorCommands.indexOf('npm run compile');
		const tests = floorCommands.indexOf('xvfb-run -a npm run test:ext:floor');
		expect(install).toBeGreaterThan(-1);
		expect(compile).toBeGreaterThan(install);
		expect(tests).toBeGreaterThan(compile);
		const step = floor.steps[floorIndex((candidate) => candidate.run === 'xvfb-run -a npm run test:ext:floor')];
		expect(step).not.toHaveProperty('continue-on-error');
		expect(step).not.toHaveProperty('if');
		// VS Code needs a display: the step makes sure Xvfb is there before it.
		expect(floorIndex((candidate) => candidate.run?.includes('command -v xvfb-run') === true)).toBeGreaterThan(-1);
		expect(floorIndex((candidate) => candidate.run?.includes('command -v xvfb-run') === true)).toBeLessThan(floorIndex((candidate) => candidate === step));
	});

	it('caches the floor build under a key of its own, which neither job restores for the other', () => {
		const cache = floor.steps[floorIndex((step) => step.uses?.startsWith('actions/cache'))];
		const tests = floorIndex((step) => step.run === 'xvfb-run -a npm run test:ext:floor');
		expect(floor.steps.indexOf(cache)).toBeGreaterThan(-1);
		expect(floor.steps.indexOf(cache)).toBeLessThan(tests);
		expect(cache.with?.path).toBe('.vscode-test');
		expect(cache.with?.key).toContain('-${{ github.run_id }}');
		// `restore-keys` restores the newest entry whose key starts with it: a prefix the other job's key starts with would
		// restore that job's build — the newest release in the floor's job, or the floor's alone in the matrix jobs.
		const ciCache = job.steps[stepIndex((candidate) => candidate.uses?.startsWith('actions/cache'))];
		expect(restorePrefix(cache)).not.toBe('');
		expect(cache.with?.key?.startsWith(restorePrefix(cache))).toBe(true);
		expect(cache.with?.key?.startsWith(restorePrefix(ciCache))).toBe(false);
		expect(ciCache.with?.key?.startsWith(restorePrefix(cache))).toBe(false);
	});

	it('gives the floor job a limit of 30 minutes as well', () => {
		// One download and one launch of VS Code; without the limit a hung download or launch costs six hours.
		expect(floor['timeout-minutes']).toBe(30);
	});

	it('runs the keybinding probe on Windows in a job of its own, once per run, which no other job can skip', () => {
		// The other jobs run on Ubuntu, where the probe reads the `key` half of each chord on Linux alone: nothing had pressed a key on
		// Windows, neither `ctrl+alt+j`, the first key of the chords there, nor the control `alt+y`, chosen from the defaults (INFRA-52).
		// A job of its own (INFRA-61, a human's decision), as the floor's: it waits for no other job, and no other job waits for it.
		expect(windows['runs-on']).toBe('windows-latest');
		expect(windows).not.toHaveProperty('strategy');
		const setup = windows.steps.find((step) => step.uses?.startsWith('actions/setup-node'));
		// The probe drives VS Code with the WebSocket that Node 22 ships.
		expect(setup?.with?.['node-version']).toBe(22);
		// Any of these would let a broken probe through or tie it to another job: one that waits for another job is skipped when that
		// one fails; one that cannot fail the run, or never runs, measures nothing.
		expect(windows).not.toHaveProperty('needs');
		expect(windows).not.toHaveProperty('if');
		expect(windows).not.toHaveProperty('continue-on-error');
		// Nor may the matrix job wait for this one. A Windows run that fails — its first may (BACKLOG INFRA-61: what was not verified) —
		// would then skip the gate and the extension tests on both Node versions: the coupling the floor's job was taken out of
		// (INFRA-9b). The floor's own `needs` is read in its spec.
		expect(job).not.toHaveProperty('needs');
		// The decision's three commands, in order and alone. `npm run compile` builds `out/extension.js`, without which the probe refuses
		// to run. No `xvfb-run`: it is Linux's. Neither `npm run check` nor the extension tests: neither has ever run on Windows, and
		// this job does not ask them to.
		expect(windowsCommands).toEqual(['npm ci', 'npm run compile', 'node scripts/test/keybinding.test.js']);
		const step = windows.steps[windowsIndex((candidate) => candidate.run === 'node scripts/test/keybinding.test.js')];
		expect(step).not.toHaveProperty('continue-on-error');
		expect(step).not.toHaveProperty('if');
	});

	it('caches the Windows build under a key of its own, which neither other job restores for it or from it', () => {
		const cache = windows.steps[windowsIndex((step) => step.uses?.startsWith('actions/cache'))];
		const probe = windowsIndex((step) => step.run === 'node scripts/test/keybinding.test.js');
		expect(windows.steps.indexOf(cache)).toBeGreaterThan(-1);
		expect(windows.steps.indexOf(cache)).toBeLessThan(probe);
		expect(cache.with?.path).toBe('.vscode-test');
		// A per-run key never exists yet, so no existing entry skips the save, and the prefix restores the previous run's snapshot.
		expect(cache.with?.key).toContain('-${{ github.run_id }}');
		expect(restorePrefix(cache)).not.toBe('');
		expect(cache.with?.key?.startsWith(restorePrefix(cache))).toBe(true);
		// A Windows build restored in an entry of the other jobs', or theirs in its: a key that starts with another job's restore prefix is restored there.
		const ciCache = job.steps[stepIndex((step) => step.uses?.startsWith('actions/cache'))];
		const floorCache = floor.steps[floorIndex((step) => step.uses?.startsWith('actions/cache'))];
		for (const other of [ciCache, floorCache]) {
			expect(other.with?.key?.startsWith(restorePrefix(cache))).toBe(false);
			expect(cache.with?.key?.startsWith(restorePrefix(other))).toBe(false);
		}
	});

	it('gives the Windows job a limit of 30 minutes as well', () => {
		// One download and two launches of VS Code, as the probe takes in the matrix jobs, whose limit this is.
		expect(windows['timeout-minutes']).toBe(30);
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
		expect(called).toEqual(expect.arrayContaining(['check', 'test:ext']));
		expect(npmScripts(floor)).toEqual(expect.arrayContaining(['compile', 'test:ext:floor']));
		expect(npmScripts(windows)).toEqual(expect.arrayContaining(['compile']));
		for (const script of [...called, ...npmScripts(floor), ...npmScripts(windows)]) {
			expect(scripts, `npm run ${script}`).toHaveProperty(script);
		}
	});

	it('gives up on a job after 30 minutes', () => {
		// Several times what the job takes, its VS Code download being its longest step. Without the limit a hung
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
