import { readFileSync } from 'fs';
import { load } from 'js-yaml';
import { resolve } from 'path';
import { describe, expect, it } from 'vitest';

/**
 * `.github/workflows/ci.yml`. GitHub Actions can be neither run nor read from here, so this is
 * the local check that the file stays valid YAML, keeps its triggers, runs the gate and the
 * extension tests, and only calls npm scripts that exist in package.json.
 */

interface Step {
	name?: string;
	uses?: string;
	run?: string;
	with?: Record<string, string>;
}

interface Workflow {
	on: Record<string, unknown>;
	jobs: Record<
		string,
		{
			'runs-on': string;
			strategy: { matrix: { 'node-version': number[] } };
			steps: Step[];
		}
	>;
}

// __dirname = <repo>/src/test/unit when vitest runs the TypeScript sources.
const root = resolve(__dirname, '..', '..', '..');
const read = (file: string): string => readFileSync(resolve(root, file), 'utf8');

const workflow = load(read('.github/workflows/ci.yml')) as Workflow;
const { scripts } = JSON.parse(read('package.json')) as { scripts: Record<string, string> };

const job = workflow.jobs.ci;
const commands = job.steps.map((step) => step.run).filter((run): run is string => run !== undefined);
const stepIndex = (predicate: (step: Step) => boolean | undefined): number => job.steps.findIndex(predicate);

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

	it('restores the VS Code build before the tests and saves a fresh snapshot after them', () => {
		const cache = stepIndex((step) => step.uses?.startsWith('actions/cache'));
		const tests = stepIndex((step) => step.run?.startsWith('xvfb-run -a npm run test:ext'));
		expect(cache).toBeGreaterThan(-1);
		expect(cache).toBeLessThan(tests);

		expect(job.steps[cache].with?.path).toBe('.vscode-test');
		// A per-run key never exists yet, so the save after the job always happens and caches a
		// newer VS Code build; the prefix restores the previous run's snapshot first.
		expect(job.steps[cache].with?.key).toContain('-${{ github.run_id }}');
		expect(job.steps[cache].with?.['restore-keys']).toContain('vscode-test-${{ runner.os }}-');
	});

	it('only calls npm scripts that exist in package.json', () => {
		const called = commands.flatMap((command) => [...command.matchAll(/npm run ([\w:-]+)/g)].map((match) => match[1]));
		expect(called).toEqual(expect.arrayContaining(['check', 'test:ext']));
		for (const script of called) {
			expect(scripts, `npm run ${script}`).toHaveProperty(script);
		}
	});
});
