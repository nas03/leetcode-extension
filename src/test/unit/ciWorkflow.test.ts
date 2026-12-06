import { spawnSync } from 'child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { load } from 'js-yaml';
import { tmpdir } from 'os';
import { dirname, join, resolve, sep } from 'path';
import { afterAll, describe, expect, it, type TestContext } from 'vitest';

/**
 * `.github/workflows/ci.yml`, and every other workflow file for what holds for each. GitHub Actions can be neither
 * run nor read from here, so this is the local check that the files stay valid YAML, that CI keeps its triggers,
 * runs the gate, the extension tests and the keybinding probe, in a job of its own the suite on the oldest VS Code and in a
 * third the same three on Windows, that no job hangs, calls an npm script that does not exist, runs a step before its checkout or runs a
 * command by another shell or from another folder and uses no YAML merge key, which the parser here cannot unfold (INFRA-129), and that each
 * job's cache of the VS Code build is keyed on the build: restored before the tests, saved after them whatever they said, and only where
 * the download marked it complete — the check of it run by bash, and held to the library that marks it (INFRA-12c, INFRA-12e) —, and that each job installs
 * the package sortedcontainers for the `python3` the specs on it start, before its first command that runs a spec (BACKLOG P2-200).
 * A job of `ci.yml` renamed or removed is red by name, and each spec that reads it is skipped with that as its reason, so the file still
 * loads and its other specs report their own verdicts (INFRA-66: `reads`, in the describe of `ci.yml`).
 */

interface Step {
	id?: string;
	name?: string;
	uses?: string;
	run?: string;
	shell?: string;
	'working-directory'?: string;
	env?: Record<string, string>;
	'timeout-minutes'?: number;
	with?: Record<string, string>;
	'continue-on-error'?: boolean | string;
	if?: string;
}

/** What says of a `run` step's shell and of the folder it runs from: the step, the `run` defaults of its job, those of its workflow (INFRA-129). */
interface RunWhere {
	shell?: string;
	'working-directory'?: string;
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
	defaults?: { run?: RunWhere | null };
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
	defaults?: { run?: RunWhere | null };
}

/** The jobs of `ci.yml` these specs read by name: what each spec reads of them. */
interface Jobs {
	ci: Job;
	floor: AnyJob & { 'runs-on': string; steps: Step[] };
	windows: AnyJob & { 'runs-on': string; steps: Step[] };
}

type JobName = keyof Jobs;

/**
 * `ci.yml`, as these specs read it. A job it names no more — renamed or removed — is `undefined` in `jobs`: nothing reads on past one
 * where the file loads, so one missing is not the end of the file (INFRA-66).
 */
interface Workflow {
	on: Record<string, unknown>;
	concurrency: Concurrency;
	jobs: Partial<Jobs>;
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

/** The commands of the `run` steps of a job, in the order it runs them. */
const commandsOf = (job: AnyJob): string[] => (job.steps ?? []).flatMap((step) => (step.run === undefined ? [] : [step.run]));

/** Where the first step of a job that `predicate` accepts is: -1 when there is none. */
const indexIn = (job: AnyJob, predicate: (step: Step) => boolean | undefined): number => (job.steps ?? []).findIndex(predicate);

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

/**
 * The `run` steps of the workflows' jobs that would run by a `shell` other than the keyword `bash` or from a `working-directory`, each as
 * `<file>: <job>: step <place> (<name or id>): <what says it>[, from <where>]` (BACKLOG INFRA-129). A step that cannot fail the job measures
 * nothing, and the specs below ask of the gate, the tests, the probe and the step that names the build that they can. With no `shell` the
 * runner runs the command in the shell of its system, and `bash`, the keyword, is what the three checks of the build name (INFRA-12c)
 * [GitHub's documentation, remembered: the loop is offline]. Any other `shell` names a command of its own, and the step ends as that command
 * ends: a bash run without `-e` ends with the status of its last command, so a failed command passes where another follows it. A
 * `working-directory` runs the command from another folder than the one the checkout filled. Both are named, whatever they say and wherever
 * they are said — the step, the `run` defaults of its job, those of its workflow, the nearest of the three alone counting, as the runner takes
 * them [remembered]. `env` and `timeout-minutes` are not named — the item's decision, held by the rows of the describe below —: neither gives
 * up the exit code.
 */
const anotherShellOrFolder = (workflows: [string, AnyWorkflow][]): string[] =>
	workflows.flatMap(([file, workflow]) =>
		Object.entries(workflow.jobs).flatMap(([name, job]) =>
			(job.steps ?? []).flatMap((step, at) => {
				if (step.run === undefined) {
					return [];
				}
				// What says of the step, the nearest first.
				const said: [from: string, where: RunWhere | null | undefined][] = [
					['', step],
					["the job's defaults", job.defaults?.run],
					["the workflow's defaults", workflow.defaults?.run],
				];
				const named = (['shell', 'working-directory'] as const).flatMap((key) => {
					// The first that says something of the key is the one the runner takes.
					const nearest = said.find(([, where]) => where?.[key] !== undefined);
					if (nearest === undefined || (key === 'shell' && nearest[1]?.[key] === 'bash')) {
						return [];
					}
					const [from, where] = nearest;
					return [`${key} ${JSON.stringify(where?.[key])}${from === '' ? '' : `, from ${from}`}`];
				});
				if (named.length === 0) {
					return [];
				}
				const label = step.name ?? step.id;
				return [`${file}: ${name}: step ${at}${label === undefined ? '' : ` (${label})`}: ${named.join(', ')}`];
			}),
		),
	);

/**
 * Where a workflow file uses a YAML merge key — `<<: *anchor` —, each as `<file>: <path of the mapping that holds it>` (BACKLOG INFRA-129). The
 * parser of these specs leaves it a key named `<<`, and what it merges is read by no spec: a `shell`, a folder or a whole step brought in by one
 * would be seen by nothing here. An alias alone (`*anchor`) is resolved. What GitHub's parser makes of a merge key was not read [the loop is
 * offline], so one is refused whatever it merges; a describe of its own holds the parser to this.
 */
const mergeKeysIn = (file: string, node: unknown, path = ''): string[] =>
	typeof node !== 'object' || node === null
		? []
		: Object.entries(node).flatMap(([key, value]) => {
				const below = path === '' ? key : `${path}.${key}`;
				return [...(key === '<<' ? [`${file}: ${path === '' ? '(the top level)' : path}`] : []), ...mergeKeysIn(file, value, below)];
			});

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

	it('run no command by another shell or from another folder, in any job', () => {
		// INFRA-129. A step that cannot fail the job measures nothing, and the shell of a step — said by the step or by the defaults above
		// it — ends the step as it ends. Which steps would run by another is `anotherShellOrFolder`'s to say, held by the describe below;
		// the three checks of the build name `bash` (INFRA-12c).
		expect(anotherShellOrFolder(workflows)).toEqual([]);
	});

	it('use no YAML merge key, which the parser of these specs cannot unfold', () => {
		// INFRA-129. A merge key is left a key named `<<` by the parser here, and what it merges is read by no spec: a shell, a folder or a whole
		// step brought in by one would be seen by nothing. Which places hold one is `mergeKeysIn`'s to say, held by the describe below.
		expect(workflows.flatMap(([file, workflow]) => mergeKeysIn(file, workflow))).toEqual([]);
	});
});

describe('which jobs are named as starting without a checkout', () => {
	const checkout: Step = { uses: 'actions/checkout@v7' };
	const setup: Step = { uses: 'actions/setup-node@v7' };
	// The jobs of a workflow file as js-yaml gives them, and what is named of them.
	const cases: [string, Record<string, AnyJob>, string[]][] = [
		['a job that starts with the checkout is not named', { ci: { steps: [checkout, setup] } }, []],
		[
			'a job that starts with a checkout at another version is not named',
			{ ci: { steps: [{ uses: 'actions/checkout@v4' }] } },
			[],
		],
		['a job whose checkout comes second is named', { ci: { steps: [setup, checkout] } }, ['ci.yml: ci']],
		[
			'a job with a checkout of another owner in the first place is named',
			{ ci: { steps: [{ uses: 'someone/checkout@v7' }] } },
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

describe('which steps are named as run by another shell or from another folder', () => {
	const checkout: Step = { uses: 'actions/checkout@v7' };
	const gate: Step = { run: 'npm run check' };
	// The jobs of a workflow file as js-yaml gives them, and what is named of them.
	const cases: [string, Record<string, AnyJob>, string[]][] = [
		['a step with a command alone is not named', { ci: { steps: [checkout, gate] } }, []],
		[
			'a step that names the keyword bash is not named, as the three checks of the build do',
			{ ci: { steps: [{ name: 'Whether the VS Code build is complete', run: 'ls -d .vscode-test', shell: 'bash', env: { BUILD: '1.74.0' } }] } },
			[],
		],
		['a step that names another shell of the runner is named', { ci: { steps: [{ ...gate, shell: 'sh' }] } }, ['ci.yml: ci: step 0: shell "sh"']],
		[
			'a step that names bash with a place for the script is named: that is not the keyword',
			{ ci: { steps: [{ ...gate, shell: 'bash {0}' }] } },
			['ci.yml: ci: step 0: shell "bash {0}"'],
		],
		['the keyword in another case is named too', { ci: { steps: [{ ...gate, shell: 'Bash' }] } }, ['ci.yml: ci: step 0: shell "Bash"']],
		['a step that names a program to run its script is named', { ci: { steps: [{ ...gate, shell: 'node {0}' }] } }, ['ci.yml: ci: step 0: shell "node {0}"']],
		[
			'a step that names a folder is named, the folder of the checkout among them',
			{ ci: { steps: [{ name: 'Extension tests', run: 'npm run test:ext', 'working-directory': '.' }] } },
			['ci.yml: ci: step 0 (Extension tests): working-directory "."'],
		],
		[
			'a step that names a shell and a folder is named once, with both, by its id where it has no name',
			{ ci: { steps: [{ id: 'probe', run: 'node scripts/test/keybinding.test.js', shell: 'pwsh', 'working-directory': 'scripts' }] } },
			['ci.yml: ci: step 0 (probe): shell "pwsh", working-directory "scripts"'],
		],
		// The item's decision (BACKLOG INFRA-129): neither gives up the exit code, so neither is named.
		['a step that names an environment for its command is not named', { ci: { steps: [{ ...gate, env: { BUILD: '1.74.0' } }] } }, []],
		['a step that names a limit of its own is not named', { ci: { steps: [{ ...gate, 'timeout-minutes': 5 }] } }, []],
		[
			'a step with a condition or continue-on-error is not named here: other specs ask whether it can fail the job',
			{ ci: { steps: [{ ...gate, if: 'always()', 'continue-on-error': true }] } },
			[],
		],
		['a step that calls an action is not named, whatever else it names', { ci: { steps: [{ ...checkout, shell: 'sh', 'working-directory': '.' }] } }, []],
		['a job with no step, and one that only calls a reusable workflow, name none', { ci: {}, called: { uses: './.github/workflows/other.yml' } }, []],
	];

	it.each(cases)('%s', (_, jobs, named) => {
		expect(anotherShellOrFolder([['ci.yml', { jobs }]])).toEqual(named);
	});

	it('names each with its file, its job and the place of its step, of whichever file it is in', () => {
		const files: [string, AnyWorkflow][] = [
			['ci.yml', { jobs: { ci: { steps: [gate, { ...gate, shell: 'sh' }] } } }],
			['other.yml', { jobs: { ci: { steps: [gate] }, probe: { steps: [{ ...gate, 'working-directory': 'scripts' }] } } }],
		];
		expect(anotherShellOrFolder(files)).toEqual(['ci.yml: ci: step 1: shell "sh"', 'other.yml: probe: step 0: working-directory "scripts"']);
	});

	// A `run` step takes its shell and its folder from the first that says something of them: the step, the `run` defaults of its job, those of
	// its workflow [remembered]. A default puts them on every step with a command under it, and is named on each.
	const defaulted: [string, AnyWorkflow, string[]][] = [
		[
			'a shell the defaults of a job name is named on each of its steps with a command, and nowhere else',
			{ jobs: { ci: { defaults: { run: { shell: 'bash {0}' } }, steps: [checkout, gate] }, floor: { steps: [gate] } } },
			["ci.yml: ci: step 1: shell \"bash {0}\", from the job's defaults"],
		],
		[
			'what the step says is named from the step, where the defaults say something too',
			{ jobs: { ci: { defaults: { run: { shell: 'sh' } }, steps: [{ ...gate, shell: 'pwsh' }] } } },
			['ci.yml: ci: step 0: shell "pwsh"'],
		],
		[
			'the defaults of the job are nearer than those of the workflow',
			{ defaults: { run: { shell: 'pwsh' } }, jobs: { ci: { defaults: { run: { shell: 'sh' } }, steps: [gate] } } },
			["ci.yml: ci: step 0: shell \"sh\", from the job's defaults"],
		],
		[
			'a folder the defaults of a workflow name is named on each step with a command of each of its jobs, from there',
			{ defaults: { run: { 'working-directory': 'src' } }, jobs: { ci: { steps: [gate] }, floor: { steps: [checkout, gate] } } },
			[
				"ci.yml: ci: step 0: working-directory \"src\", from the workflow's defaults",
				"ci.yml: floor: step 1: working-directory \"src\", from the workflow's defaults",
			],
		],
		[
			'the keyword bash in the defaults of a workflow names nothing, and neither does a job with defaults and no step with a command',
			{ defaults: { run: { shell: 'bash' } }, jobs: { ci: { steps: [gate] }, floor: { defaults: { run: { shell: 'sh' } }, steps: [checkout] } } },
			[],
		],
		[
			'the keyword bash said by the step names nothing over a shell the defaults of the job name',
			{ jobs: { ci: { defaults: { run: { shell: 'sh' } }, steps: [{ ...gate, shell: 'bash' }] } } },
			[],
		],
		[
			'each key asks for the nearest that says something of it alone: a folder the defaults of a job name hides no shell the workflow names',
			{
				defaults: { run: { shell: 'pwsh' } },
				jobs: { ci: { defaults: { run: { 'working-directory': 'src' } }, steps: [gate] } },
			},
			["ci.yml: ci: step 0: shell \"pwsh\", from the workflow's defaults, working-directory \"src\", from the job's defaults"],
		],
	];

	it.each(defaulted)('%s', (_, workflow, named) => {
		expect(anotherShellOrFolder([['ci.yml', workflow]])).toEqual(named);
	});
});

describe('where a YAML merge key is named', () => {
	// Documents as the parser gives them, with the key `<<` where a merge key was written, and what is named of them.
	const cases: [string, unknown, string[]][] = [
		['a document without one names nothing', { on: { push: null }, jobs: { ci: { steps: [{ uses: 'a/b@v1', with: { x: '1' } }] } } }, []],
		[
			'one is named by the path of the mapping that holds it, under a list and at the top level too',
			{
				'<<': { env: { A: '1' } },
				jobs: { ci: { steps: [{ run: 'npm run check', '<<': { shell: 'bash {0}' } }] } },
			},
			['ci.yml: (the top level)', 'ci.yml: jobs.ci.steps.0'],
		],
	];

	it.each(cases)('%s', (_, document, named) => {
		expect(mergeKeysIn('ci.yml', document)).toEqual(named);
	});

	// What the rule rests on: the parser of these specs. An alias alone is resolved; a merge key stays a key named `<<`, and the shell it brings
	// is seen by `anotherShellOrFolder` not at all. A parser that came to unfold the one would turn this red — and the other specs would read
	// what it merges.
	it('is left a key by the parser, where an alias alone is resolved, and hides a shell from the reading of the steps', () => {
		const document = load(
			[
				'shared: &shared',
				'  shell: bash {0}',
				'env: &env',
				'  A: \'1\'',
				'jobs:',
				'  ci:',
				'    env: *env',
				'    steps:',
				'      - <<: *shared',
				'        run: npm run check',
				'',
			].join('\n'),
		) as AnyWorkflow;
		const job = document.jobs.ci as AnyJob & { env?: unknown };
		expect(job.env).toEqual({ A: '1' });
		expect(Object.keys(job.steps?.[0] ?? {})).toEqual(['<<', 'run']);
		expect(anotherShellOrFolder([['ci.yml', document]])).toEqual([]);
		expect(mergeKeysIn('ci.yml', document)).toEqual(['ci.yml: jobs.ci.steps.0']);
	});
});

describe('CI workflow (.github/workflows/ci.yml)', () => {
	/**
	 * The jobs of `ci.yml` among `names` that it names no more: renamed or removed, or left with nothing under the name, which the
	 * parser reads as `null`. A file with no `jobs` at all names none of them.
	 */
	const absent = (names: readonly JobName[]): JobName[] =>
		names.filter((name) => {
			const job = (workflow.jobs ?? {})[name];
			return job === undefined || job === null;
		});

	/** Why a spec is skipped: the job, or jobs, of `missing`, which `ci.yml` names no more. */
	const noJob = (missing: readonly JobName[]): string => `ci.yml names no job ${missing.map((name) => `"${name}"`).join(', ')}`;

	/** Every job a spec below declares to `reads`. */
	const declared = new Set<JobName>();

	/** The readers as each starts, and as each reaches its body: with `skipped`, what the `afterAll` below accounts for. */
	const started = new Set<string>();
	const reached = new Set<string>();

	/** Each reader skipped, and the jobs missing from `ci.yml` at it. */
	const skipped: { spec: string; missing: JobName[] }[] = [];

	/**
	 * A spec that reads the jobs `names` of `ci.yml`, which it hands to `body` by name: the parameter is typed by `names`, so a job
	 * the spec does not declare cannot be read. The test's context is handed on with them, for a spec to make itself pending
	 * where what it needs is not there (bash, below). One the file names no more is not read: the spec is skipped, with `noJob` as its
	 * reason, and never passed on a job that is not there; without the skip it would fail with the one `TypeError` every such spec
	 * shares. The spec of the names is red by then. Vitest's `default` reporter prints the reason after the title, as it lists every
	 * spec of a file with a red one; the `minimal` reporter, its choice in an agent's session, prints the file's counts alone:
	 * `1 failed | 4 skipped`.
	 */
	const reads =
		<Names extends JobName[]>(...names: Names) =>
		(title: string, body: (jobs: Pick<Jobs, Names[number]>, context: TestContext) => unknown): void => {
			for (const name of names) {
				declared.add(name);
			}
			it(title, (context) => {
				started.add(title);
				const missing = absent(names);
				if (missing.length > 0) {
					skipped.push({ spec: title, missing });
					context.skip(noJob(missing));
				}
				// Each of `names` is there.
				reached.add(title);
				return body(
					Object.fromEntries(names.map((name) => [name, workflow.jobs[name]])) as Pick<Jobs, Names[number]>,
					context,
				);
			});
		};

	/**
	 * The jobs of `ci.yml` that cache a VS Code build, and what differs between them (BACKLOG INFRA-12c): the command of the step that names
	 * the build — `src/test/ciVersions.ts`, asked for `floor` in the job that runs on it alone (INFRA-124) —, the output of that step which
	 * names it, and the first and the last command of the job to download the build or to need it.
	 */
	const builds: { job: JobName; naming: string; build: string; firstUse: string; lastUse: string }[] = [
		{
			job: 'ci',
			naming: 'node out/test/ciVersions.js',
			build: 'stable',
			firstUse: 'xvfb-run -a npm run test:ext',
			lastUse: 'xvfb-run -a node scripts/test/keybinding.test.js',
		},
		{
			job: 'floor',
			naming: 'node out/test/ciVersions.js floor',
			build: 'floor',
			firstUse: 'xvfb-run -a npm run test:ext:floor',
			lastUse: 'xvfb-run -a npm run test:ext:floor',
		},
		{
			job: 'windows',
			naming: 'node out/test/ciVersions.js',
			build: 'stable',
			firstUse: 'npm run test:ext',
			lastUse: 'node scripts/test/keybinding.test.js',
		},
	];

	/**
	 * A job's cache of the VS Code build, as the specs below read it: where each of its four steps is — the one that names the build by
	 * `naming`, the restore, the check that the build is complete and the save —, `-1` where the job has no such step.
	 */
	const buildCacheOf = (job: AnyJob, naming: string) => ({
		naming: indexIn(job, (step) => step.run === naming),
		restore: indexIn(job, (step) => step.uses?.startsWith('actions/cache/restore')),
		complete: indexIn(job, (step) => step.run?.includes('is-complete') === true),
		save: indexIn(job, (step) => step.uses?.startsWith('actions/cache/save')),
	});

	/** The commands of the `run` steps of `ci.yml` that run a spec: the gate and `npm test` the unit specs, each of the others the suite's. */
	const SPEC_COMMANDS = ['npm test', 'npm run check', 'xvfb-run -a npm run test:ext', 'xvfb-run -a npm run test:ext:floor', 'npm run test:ext'];
	/**
	 * The two spec files of P2-111 that start a real `python3` on the package sortedcontainers and decide their half by whether it can import it:
	 * among the files the spec below finds in the tree, never their whole.
	 */
	const SPECS_ON_THE_PACKAGE = ['src/test/unit/text/runnerPrelude.test.ts', 'src/test/suite/runExamples.test.ts'];
	/** The argument list of the probe of the package, as a spec of it writes it in its code: `spawnSync('<interpreter>', ['-c', 'import sortedcontainers'], …)`. */
	const PROBE = "['-c', 'import sortedcontainers']";
	/**
	 * A file's text with its comment lines left out — those that start, after whitespace, with a line comment's slashes or with an asterisk, as
	 * the lines of a block comment do —: a comment quoting a call is no call.
	 */
	const codeOf = (text: string): string => text.split('\n').filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line)).join('\n');
	/**
	 * The step that installs the package for `interpreter`, the one the specs start (BACKLOG P2-200): into the user's site of that interpreter — by
	 * `<interpreter> -m pip`, the pip of that interpreter and of no other on the path —, then what that interpreter imports, printed for the log. Which
	 * interpreter each job's step names is the spec of the coupling's to ask, by the job's system (BACKLOG INFRA-201).
	 */
	const sortedcontainersStep = (interpreter: string): string => `${interpreter} -m pip install --user sortedcontainers && `
		+ `${interpreter} -c "import sortedcontainers; print('sortedcontainers', getattr(sortedcontainers, '__version__', 'of no version'), 'from', sortedcontainers.__file__)"`;
	/** The interpreter a step of the package installs for: the first word of its command, where the command is of that form; else `undefined`. */
	const stepInterpreter = (run: string | undefined): string | undefined => /^(\S+) -m pip install --user sortedcontainers && /.exec(run ?? '')?.[1];
	/**
	 * How a spec on the package names an interpreter, as the spec of the coupling reads it: a name in quotes, the same on every system, or one by
	 * system — `process.platform === 'win32' ? '<on Windows>' : '<elsewhere>'`, as `src/runExamples.ts` and INFRA-185 name `python` on Windows. Three
	 * groups: the name, the Windows one, the other one. A name given another way is read as none, and the spec of the coupling is red on it.
	 */
	const NAMED = String.raw`(?:'([^']+)'|process\.platform === 'win32' \? '([^']+)' : '([^']+)')`;
	/** `text` with every character a regular expression reads as more than itself escaped: an interpreter's name, `python3.12`, as written. */
	const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	/** The interpreter of `match`, read by `NAMED` from its group `at` on, on `system`. */
	const namedOn = (match: RegExpMatchArray, at: number, system: 'win32' | 'linux'): string =>
		match[at] ?? (system === 'win32' ? match[at + 1] : match[at + 2]);

	// A skipped spec fails nothing. Each reader that starts is to reach its body, or to be skipped for a job that was missing: a skip
	// of any other kind would leave the gate green on a spec that never ran — save the bash spec's own, below, which is pending by design
	// where there is no bash and reaches its body before it skips.
	afterAll(() => {
		const forAMissingJob = new Set(skipped.filter((skip) => skip.missing.length > 0).map((skip) => skip.spec));
		const neither = [...started].filter((spec) => !reached.has(spec) && !forAMissingJob.has(spec));
		expect(neither, 'neither ran nor was skipped for a job missing from ci.yml').toEqual([]);
	});

	it('triggers on every push and pull request, without branch filters', () => {
		// A YAML 1.1 parser would read the unquoted `on` key as the boolean `true`.
		expect(workflow.on).toEqual(expect.objectContaining({ push: null, pull_request: null }));
	});

	it('names the jobs the specs below read — ci, floor and windows —, each by its name', () => {
		// A job renamed or removed must not end this file before a test runs, "no tests" in place of every verdict (INFRA-66). It is red
		// here, by name. Each spec below that reads the job is skipped and names it too (`reads`), and a skipped spec fails nothing:
		// so what this asks for is every job those declare, whichever spec adds one.
		const missing = absent([...declared]);
		expect(missing, `${noJob(missing)}; the file names ${Object.keys(workflow.jobs ?? {}).join(', ')}`).toEqual([]);
	});

	// A job's `continue-on-error: true` leaves the run's status green with the job red — the gate, the suite or the probe red and the run
	// green —, and a job's `if` may keep it from running at all, which measures nothing: GitHub's documentation, as remembered, not run on
	// GitHub (BACKLOG INFRA-203). The matrix job `ci` was asked neither until then, of some of its steps alone. A spec per job, so that one
	// job renamed skips the ask of that job alone.
	for (const name of ['ci', 'floor', 'windows'] as const) {
		reads(name)(`lets the job ${name} fail the run and always run: no continue-on-error and no if of its own`, (jobs) => {
			const job: AnyJob = jobs[name];
			expect(job, `the job "${name}" carries a continue-on-error of its own`).not.toHaveProperty('continue-on-error');
			expect(job, `the job "${name}" carries an if of its own`).not.toHaveProperty('if');
		});
	}

	reads('ci')('installs from the lockfile on a Linux runner, on every supported Node version', ({ ci: job }) => {
		// @vscode/test-electron 3.x needs Node >= 22; 24 is the current LTS line.
		expect(job['runs-on']).toBe('ubuntu-latest');
		expect(job.strategy.matrix['node-version']).toEqual([22, 24]);
		const setup = job.steps.find((step) => step.uses?.startsWith('actions/setup-node'));
		expect(setup?.with?.['node-version']).toBe('${{ matrix.node-version }}');
		expect(commandsOf(job)).toContain('npm ci');
	});

	reads('ci')('runs the local gate, then the extension tests on a virtual display', ({ ci: job }) => {
		const commands = commandsOf(job);
		const gate = commands.indexOf('npm run check');
		const tests = commands.indexOf('xvfb-run -a npm run test:ext');
		expect(gate).toBeGreaterThan(-1);
		expect(tests).toBeGreaterThan(gate);
	});

	reads('ci')('runs the keybinding probe after the extension tests, and lets it fail the job', ({ ci: job }) => {
		// `scripts/test/keybinding.test.js` reuses the VS Code build the tests left in .vscode-test, so it runs after them.
		// On Linux it is the only run that measures the `key` half of a chord. A path that does not exist fails the job
		// when it reaches the step, on GitHub alone.
		const commands = commandsOf(job);
		const tests = commands.indexOf('xvfb-run -a npm run test:ext');
		const probe = commands.indexOf('xvfb-run -a node scripts/test/keybinding.test.js');
		expect(tests).toBeGreaterThan(-1);
		expect(probe).toBeGreaterThan(tests);
		expect(existsSync(resolve(root, 'scripts/test/keybinding.test.js'))).toBe(true);
		// Either would let a bound key through: a step that cannot fail the job, or that never runs, measures nothing.
		const step = job.steps[indexIn(job, (candidate) => candidate.run === 'xvfb-run -a node scripts/test/keybinding.test.js')];
		expect(step).not.toHaveProperty('continue-on-error');
		expect(step).not.toHaveProperty('if');
	});

	reads('ci', 'floor')('runs the suite on the oldest VS Code in a job of its own, once per run, which no other job can skip', ({ ci: job, floor }) => {
		// `npm run test:ext:floor` downloads the oldest VS Code `engines.vscode` admits — 1.74.0 — and runs the same suite on it:
		// `npm run check` compiles against that version's API alone, and the extension tests run the newest release. A job of its
		// own (INFRA-9b, a human's decision): in the matrix job it ran once per Node version, although the suite runs on that VS
		// Code's own Node either way, and a failed keybinding probe skipped it (the first CI run, 2026-11-30).
		expect(commandsOf(job)).not.toContain('xvfb-run -a npm run test:ext:floor');
		expect(floor['runs-on']).toBe('ubuntu-latest');
		expect(floor).not.toHaveProperty('strategy');
		const setup = floor.steps.find((step) => step.uses?.startsWith('actions/setup-node'));
		expect(setup?.with?.['node-version']).toBe(22);
		// Any of these would let a broken floor through or tie it to another job: one that waits for another job is skipped
		// when that one fails; one that cannot fail the run, or never runs, measures nothing.
		expect(floor).not.toHaveProperty('needs');
		expect(floor).not.toHaveProperty('if');
		expect(floor).not.toHaveProperty('continue-on-error');
		const floorCommands = commandsOf(floor);
		const install = floorCommands.indexOf('npm ci');
		const compile = floorCommands.indexOf('npm run compile');
		const tests = floorCommands.indexOf('xvfb-run -a npm run test:ext:floor');
		expect(install).toBeGreaterThan(-1);
		expect(compile).toBeGreaterThan(install);
		expect(tests).toBeGreaterThan(compile);
		const step = floor.steps[indexIn(floor, (candidate) => candidate.run === 'xvfb-run -a npm run test:ext:floor')];
		expect(step).not.toHaveProperty('continue-on-error');
		expect(step).not.toHaveProperty('if');
		// VS Code needs a display: the step makes sure Xvfb is there before it.
		const xvfb = indexIn(floor, (candidate) => candidate.run?.includes('command -v xvfb-run') === true);
		expect(xvfb).toBeGreaterThan(-1);
		expect(xvfb).toBeLessThan(floor.steps.indexOf(step));
	});

	reads('ci', 'floor', 'windows')(
		'installs the package sortedcontainers before the first command that runs a spec, by one step in each job that fails the job where it cannot',
		({ ci, floor, windows }) => {
			// BACKLOG P2-200, a human's decision of 2026-12-02. The suite's spec of Run Examples starts a real `python3` on a solution using `SortedList`,
			// `SortedDict` or `SortedSet` without an import: it passes when that interpreter can import the package sortedcontainers, and says what to install
			// when it cannot (P2-111). On a machine without the package — every one the loop runs on — it takes its second half, and the real package runs
			// nowhere; the unit spec of the runner's prelude runs against stand-ins of the package on either machine. CI installs it, so that the suite's spec
			// takes in each run the half that imports it. Before the first command that runs a spec: the gate runs the unit specs, each other command the
			// suite's. `--user`: the user's site needs no write access to the interpreter's own. The second command is the proof, for the log — the suite's
			// spec has one title on either half —, and by `&&` a package the interpreter cannot import fails the step after a successful install: the job is
			// red, not green on the half that needs none.
			for (const [name, job] of Object.entries({ ci, floor, windows })) {
				const installing = job.steps.filter((step) => step.run?.includes('pip install --user sortedcontainers'));
				// One step that installs the package — a second, for another interpreter or in another form, is read by nothing else —, and it is this command.
				expect(installing, `${name}: the steps that install sortedcontainers`).toHaveLength(1);
				const step = installing[0];
				// Its form: the interpreter it names is the next spec's to ask, by the job's system (INFRA-201).
				const interpreter = stepInterpreter(step.run);
				expect(interpreter, `${name}: the interpreter of the step that installs sortedcontainers, in ${step.run}`).toBeDefined();
				expect(step.run, `${name}: the step that installs sortedcontainers`).toBe(sortedcontainersStep(interpreter ?? ''));
				const at = job.steps.indexOf(step);
				const runs = job.steps.map((candidate) => candidate.run);
				const firstSpec = runs.findIndex((run) => run !== undefined && SPEC_COMMANDS.includes(run));
				expect(firstSpec, `${name}: a command that runs a spec`).toBeGreaterThan(-1);
				expect(at, `${name}: the step that installs sortedcontainers, before the first command that runs a spec`).toBeLessThan(firstSpec);
				// And right after `npm ci`, as README, the CHANGELOG and CLAUDE.md say of the three jobs: lower, just before the tests, would pass the line above.
				expect(job.steps[at - 1]?.run, `${name}: the step that installs sortedcontainers, right after npm ci`).toBe('npm ci');
				// A step that cannot fail the job, or that never runs, installs nothing, and the run is green on the half that needs no package.
				expect(step, `${name}: the step that installs sortedcontainers`).not.toHaveProperty('if');
				expect(step, `${name}: the step that installs sortedcontainers`).not.toHaveProperty('continue-on-error');
			}
		},
	);

	// A spec per job, so that one job renamed skips the reading of that job alone.
	for (const name of ['ci', 'floor', 'windows'] as const) reads(name)(
		`installs it in the job ${name} for the interpreter the specs on the package start on that job's system, and proves it by the import they ask`,
		(jobs) => {
			const job: AnyJob & { 'runs-on': string; steps: Step[] } = jobs[name];
			// Each spec on the package decides its half by whether `spawnSync('<interpreter>', ['-c', 'import sortedcontainers'])` ends with 0, and each starts
			// a solution running on an interpreter of its own: the unit spec's by `spawnSync`, the suite's through Run Examples with the interpreter its
			// `real` deps name. Each job's step is held to what they say on the system of that job's runner — Linux for `ci` and `floor`, Windows for
			// `windows` —, each file as text with its comment lines left out: a spec that comes to start another interpreter, on every system or on one —
			// `python` on Windows (BACKLOG INFRA-185) —, turns this red, naming the job, until that job's step follows it: one step for the three jobs while
			// the specs name one interpreter, a step by system once they name one by system (BACKLOG INFRA-201). Left alone, a step would install for an
			// interpreter the specs no longer ask on its system, and they would take the half that needs no package: the suite's spec red on CI alone, the
			// unit's nowhere.
			// The files are found in the tree, not listed alone: every spec file under `src/test` whose code holds the probe is read from the day it is
			// written, whatever interpreter it names. The two of P2-111 are among them, so a probe rewritten in a form this cannot read is red here, never
			// green on no file. This file alone is left out: its own code names the probe, to find it by.
			const specs = readdirSync(resolve(root, 'src/test'), { recursive: true, encoding: 'utf8' })
				.filter((entry) => entry.endsWith('.test.ts') && entry !== join('unit', 'ciWorkflow.test.ts'))
				.map((entry) => ({ file: `src/test/${entry.split(sep).join('/')}`, code: codeOf(read(`src/test/${entry}`)) }))
				.filter(({ code }) => code.includes(PROBE));
			expect(specs.map(({ file }) => file), 'the spec files on the package, found in the tree: the two of P2-111 among them').toEqual(
				expect.arrayContaining(SPECS_ON_THE_PACKAGE),
			);
			{
				// The system of the job's runner, as Node names it in `process.platform`: a runner of another kind is red until this reads it.
				const system = ({ 'ubuntu-latest': 'linux', 'windows-latest': 'win32' } as const)[job['runs-on'] as 'ubuntu-latest' | 'windows-latest'];
				expect(system, `${name}: the system of its runner, ${job['runs-on']}`).toBeDefined();
				const run = job.steps.find((candidate) => candidate.run?.includes('pip install --user sortedcontainers'))?.run ?? '';
				const [install, proof, ...rest] = run.split(' && ');
				const interpreter = /^(\S+) -m pip install --user sortedcontainers$/.exec(install)?.[1];
				expect(interpreter, `${name}: the step that installs sortedcontainers: ${run}`).toBeDefined();
				expect(rest, `${name}: the commands of the step after the install and the proof`).toEqual([]);
				expect(proof, `${name}: the proof of the step: a second command, after \` && \``).toBeTypeOf('string');
				expect(proof, `${name}: the proof of the step`).toMatch(new RegExp(`^${escaped(interpreter ?? '')} -c "import sortedcontainers; .+\\S"$`));
				for (const { file, code } of specs) {
					const on = `${name}, on ${system}: ${file}`;
					// The probe of the package, every time it is written: `spawnSync(<interpreter>, ['-c', 'import sortedcontainers'], …)`.
					const probes = [...new Set([...code.matchAll(new RegExp(String.raw`spawnSync\(${NAMED}, \['-c', 'import sortedcontainers'\]`, 'g'))]
						.map((match) => namedOn(match, 1, system)))];
					expect(probes, `${on}: the probe of the package`).toEqual([interpreter]);
					// Every interpreter a spec of the file starts by `spawnSync` on a name read by `NAMED`.
					const started = [...code.matchAll(new RegExp(String.raw`spawnSync\(${NAMED}, \[`, 'g'))].map((match) => namedOn(match, 1, system));
					// And the one the suite's file hands Run Examples for its real runs: the body of `real()` — from its `function` line to the closing brace at
					// that line's indentation, at whatever depth it is declared —, read for an `interpreter` named as `NAMED` reads it. A `real()` that takes
					// its interpreter from elsewhere, a spread of another object's, names none, and is red until this reading follows it. The unit's has no `real()`.
					const body = /^([ \t]*)function real\([^)]*\)[^{]*\{([\s\S]*?)\n\1\}/m.exec(code)?.[2];
					expect(body !== undefined, `${on}: the function real(), read from its first line to its last`).toBe(file.includes('/suite/'));
					const handed = [...(body ?? '').matchAll(new RegExp(String.raw`interpreter: \(\) => ${NAMED}`, 'g'))].map((match) => namedOn(match, 1, system));
					expect(handed, `${on}: the interpreters its real runs hand Run Examples`).toEqual(file.includes('/suite/') ? [interpreter] : []);
					expect([...new Set([...started, ...handed])], `${on}: the interpreters its specs start`).toEqual([interpreter]);
				}
			}
		},
	);

	reads('ci', 'floor', 'windows')(
		'names the VS Code build of the run after the compile, by a step that fails the job where it cannot, and restores the build under a key that names it',
		({ ci, floor, windows }) => {
			// INFRA-12c. `node out/test/ciVersions.js` reads `out/`, which `npm run check` or `npm run compile` built, and ends with 1 where it cannot
			// name the build (INFRA-12b): the steps after it do not run, so no key names an empty version. Either on the step would restore under one.
			// The key names the build, by the step's output, and the system the build is for, and nothing else — whole, as the save's condition is
			// —: anything else that changes has the entry never restored. A key new for every run had the build downloaded again by every run; one
			// with the lockfile's hash would have it downloaded again after every install, and one with the commit never twice on one commit.
			const jobs = { ci, floor, windows };
			for (const { job, naming, build } of builds) {
				const steps = jobs[job].steps;
				const { naming: named, restore } = buildCacheOf(jobs[job], naming);
				const built = indexIn(jobs[job], (step) => step.run === 'npm run check' || step.run === 'npm run compile');
				expect(built, `${job}: the command that built out/`).toBeGreaterThan(-1);
				expect(named, `${job}: ${naming}`).toBeGreaterThan(built);
				expect(restore, `${job}: actions/cache/restore`).toBeGreaterThan(named);
				const id = steps[named].id;
				expect(id, `${job}: the id of the step that names the build, for its outputs`).toMatch(/^[\w-]+$/);
				// A step that cannot fail the job, or that never runs, names no version: a restore under the key that follows is the library's
				// fallback to whatever build it finds.
				expect(steps[named], `${job}: the step that names the build`).not.toHaveProperty('if');
				expect(steps[named], `${job}: the step that names the build`).not.toHaveProperty('continue-on-error');
				// A restore that never runs is no cache: every run would download the build, and nothing on GitHub would be red.
				expect(steps[restore], `${job}: the restore`).not.toHaveProperty('if');
				expect(steps[restore].with?.key, `${job}: the key of the restore`).toBe(
					`vscode-test-\${{ runner.os }}-\${{ steps.${id}.outputs.${build} }}`,
				);
			}
		},
	);

	reads('floor')('gives the floor job a limit of 30 minutes as well', ({ floor }) => {
		// One download and one launch of VS Code; without the limit a hung download or launch costs six hours.
		expect(floor['timeout-minutes']).toBe(30);
	});

	reads('windows', 'ci')('runs the keybinding probe on Windows in a job of its own, once per run, which no other job can skip', ({ windows, ci: job }) => {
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
		// The commands in order and alone are the next spec's to read; that the probe is run at all is asked here, of the step below.
		expect(commandsOf(windows)).toContain('node scripts/test/keybinding.test.js');
		const step = windows.steps[indexIn(windows, (candidate) => candidate.run === 'node scripts/test/keybinding.test.js')];
		expect(step).not.toHaveProperty('continue-on-error');
		expect(step).not.toHaveProperty('if');
	});

	reads('windows')('runs the local gate, then the extension tests, then the keybinding probe, none on a virtual display', ({ windows }) => {
		// A human's decision of 2026-12-01 (BACKLOG INFRA-64): this job asks the gate and the extension tests of Windows as well, before the
		// probe. Until then neither had run there, although the extension writes files and folders and starts a debugger for users on Windows
		// too; what they do there is read from this job's first result, by a human after a push. The commands in order and alone — `npm ci`, the step
		// that installs the package sortedcontainers for the `python3` the specs start (BACKLOG P2-200), then the three —: `npm run check`
		// compiles `out/extension.js`, without which the probe refuses to run, so no step compiles on its own; and no command runs
		// under `xvfb-run`, which is Linux's. The step that checks the build is left out by its place, and read by the specs of the cache.
		const check = buildCacheOf(windows, 'node out/test/ciVersions.js').complete;
		const others = windows.steps.flatMap((step, at) => (step.run === undefined || at === check ? [] : [step.run]));
		expect(others).toEqual([
			'npm ci',
			sortedcontainersStep(stepInterpreter(others[1]) ?? ''),
			'npm run check',
			'node out/test/ciVersions.js',
			'npm run test:ext',
			'node scripts/test/keybinding.test.js',
		]);
		// Either would let a red gate or a red suite through: a step that cannot fail the job, or that never runs, measures nothing.
		for (const command of ['npm run check', 'npm run test:ext']) {
			const step = windows.steps[indexIn(windows, (candidate) => candidate.run === command)];
			expect(step, command).not.toHaveProperty('continue-on-error');
			expect(step, command).not.toHaveProperty('if');
		}
	});

	reads('ci', 'floor', 'windows')(
		'restores the VS Code build before the tests and saves it after the last step that needs it, under the key it restored by',
		({ ci, floor, windows }) => {
			// Restored before anything downloads it: a run that has the entry downloads nothing. Saved after the last step to need the build — the
			// keybinding probe in the jobs that run it, which downloads a release published since the tests —, so that the entry holds what the job
			// leaves. By the key alone: a `restore-keys` prefix restores the newest entry whose key starts with it, another release's build, in the
			// place of the one the run names. One restore, one check and one save, and no step of the combined `actions/cache`, whose post step
			// saves a job that succeeded alone.
			const jobs = { ci, floor, windows };
			for (const { job, naming, firstUse, lastUse } of builds) {
				const steps = jobs[job].steps;
				const { restore, complete, save } = buildCacheOf(jobs[job], naming);
				const runs = steps.map((step) => step.run);
				const first = runs.indexOf(firstUse);
				const last = runs.lastIndexOf(lastUse);
				expect(restore, `${job}: actions/cache/restore`).toBeGreaterThan(-1);
				expect(first, `${job}: ${firstUse}`).toBeGreaterThan(restore);
				expect(last, `${job}: ${lastUse}, the last of it`).toBeGreaterThan(first - 1);
				// The check after the last download too: the file is written once a build is extracted, so one before it finds nothing,
				// and a cache miss would save nothing, with nothing red anywhere.
				expect(complete, `${job}: the step that checks the build`).toBeGreaterThan(last);
				expect(save, `${job}: actions/cache/save`).toBeGreaterThan(complete);
				expect(steps[restore].uses).toMatch(/^actions\/cache\/restore@v\d+$/);
				expect(steps[save].uses).toMatch(/^actions\/cache\/save@v\d+$/);
				expect(steps[restore].with?.path).toBe('.vscode-test');
				expect(steps[save].with?.path).toBe('.vscode-test');
				expect(steps[save].with?.key).toBe(steps[restore].with?.key);
				expect(steps[restore].with).not.toHaveProperty('restore-keys');
				expect(steps.filter((step) => step.uses?.startsWith('actions/cache'))).toHaveLength(2);
				expect(steps.filter((step) => step.run?.includes('is-complete'))).toHaveLength(1);
			}
		},
	);

	reads('windows')('gives the Windows job a limit of 30 minutes as well', ({ windows }) => {
		// What the matrix job does on one Node version — one download of VS Code, the suite's two launches and the probe's two —, under that job's limit.
		expect(windows['timeout-minutes']).toBe(30);
	});

	reads('ci', 'floor', 'windows')(
		'saves the build whatever the tests said, but not from a cancelled job, not a build restored from the cache, and not one that is not complete',
		({ ci, floor, windows }) => {
			// `always()`: a step without a condition does not run after a failed one. `!cancelled()`: `always()` is true in a job being cancelled as
			// well, and a newer push cancels runs as a matter of course. The entry of a build the job restored exists already. And the build is saved
			// only where the step before found the file @vscode/test-electron writes into a build once it is whole.
			const jobs = { ci, floor, windows };
			const checks = new Set<string | undefined>();
			for (const { job, naming, build } of builds) {
				const steps = jobs[job].steps;
				const { naming: named, restore, complete, save } = buildCacheOf(jobs[job], naming);
				expect(complete, `${job}: the step that checks the build`).toBeGreaterThan(-1);
				expect(save, `${job}: actions/cache/save`).toBeGreaterThan(complete);
				expect(steps[save].if).toBe(
					`always() && !cancelled() && steps.${steps[restore].id}.outputs.cache-hit != 'true' && steps.${steps[complete].id}.outputs.complete == 'true'`,
				);
				// The check runs after a failure too, to give the save its answer. It is bash in every job, for the Windows runner's shell of its
				// own is PowerShell; and it looks for the build the key names.
				expect(steps[complete].if).toBe('always() && !cancelled()');
				expect(steps[complete].shell).toBe('bash');
				// Nor run from another folder than the workspace: in `.vscode-test` itself the script would look under
				// `.vscode-test/.vscode-test`, find no build and name nothing — saved by no run, and red nowhere. The spec below runs it
				// where the runner runs a step that names no folder.
				expect(steps[complete], `${job}: the step that checks the build`).not.toHaveProperty('working-directory');
				// The expression as the workflow holds it: `${{ steps.<id>.outputs.<name> }}`.
				expect(steps[complete].env?.BUILD).toBe(`\${{ steps.${steps[named].id}.outputs.${build} }}`);
				// `vscode-<platform>-<version>`, the folder the library names.
				expect(steps[complete].run).toContain('.vscode-test/vscode-*-"$BUILD"/is-complete');
				// And both of its branches answer through the file a step's outputs come from: a branch that answered elsewhere names no
				// output, and nothing is saved.
				expect(steps[complete].run?.match(/>> "\$GITHUB_OUTPUT"/g)).toHaveLength(2);
				checks.add(steps[complete].run);
			}
			// One script in the three jobs, which lets the run of the `ci` job's below stand for the three (INFRA-12e).
			expect(checks.size).toBe(1);
		},
	);

	// The spec below runs the check by bash, as the Windows job runs it too: where there is none, the spec is pending.
	const bashArguments = ['--noprofile', '--norc', '-eo', 'pipefail'];
	const hasBash = spawnSync('bash', [...bashArguments, '-c', 'exit 0']).status === 0;

	reads('ci')(
		'checks for the file the library writes into a build, and for it alone',
		({ ci: job }, context) => {
			if (!hasBash) {
				context.skip('bash was not found');
			}
			// INFRA-12e. The check's script as this file holds it, run by bash as the step runs it — the runner's options, which end the
			// script at its first failing command outside an `if`; in the workspace, with `GITHUB_OUTPUT` naming a file and `BUILD` the version
			// the key names —, in a folder of the spec's own. The three jobs hold the one script, which the spec before made sure of.
			const script = job.steps.find((step) => step.run?.includes('is-complete'))?.run;
			expect(script, 'the step that checks the build').toBeDefined();
			const folder = mkdtempSync(join(tmpdir(), 'ci-workflow-'));
			const output = join(folder, 'output.txt');
			try {
				// What is under .vscode-test when the step runs, and what the save is to read of it.
				const cases: [string, string[] | null, string][] = [
					['a build the library marked complete', ['vscode-linux-x64-1.149.0/is-complete'], 'complete=true'],
					['a build of another platform, named as the library names it on Windows', ['vscode-win32-x64-archive-1.149.0/is-complete'], 'complete=true'],
					['a build whose download was cut off: its folder, without the file', ['vscode-linux-x64-1.149.0/bin/code'], 'complete=false'],
					['a build of another version alone', ['vscode-linux-x64-1.74.0/is-complete'], 'complete=false'],
					['no folder of builds at all', null, 'complete=false'],
				];
				for (const [what, files, expected] of cases) {
					rmSync(join(folder, '.vscode-test'), { force: true, recursive: true });
					for (const file of files ?? []) {
						mkdirSync(dirname(join(folder, '.vscode-test', file)), { recursive: true });
						writeFileSync(join(folder, '.vscode-test', file), '');
					}
					writeFileSync(output, '');
					// As a runner hands a step its environment, with the step's two names in it: the whole of this process's, for a bash that
					// needs more of it than a path — Git's on Windows — starts under the same names here as at the probe above. A script that
					// waits is ended at ten seconds, in place of the worker of the run.
					const run = spawnSync('bash', [...bashArguments, '-c', script ?? 'exit 1'], {
						cwd: folder,
						encoding: 'utf8',
						env: { ...process.env, BUILD: '1.149.0', GITHUB_OUTPUT: output },
						timeout: 10_000,
					});
					// A step that ends in another way names no output, and the save reads it as not complete.
					expect(run.status, `${what}: the status of the step; bash said: ${run.stderr}; ${run.error}`).toBe(0);
					expect(readFileSync(output, 'utf8'), what).toBe(`${expected}\n`);
				}
			} finally {
				rmSync(folder, { force: true, recursive: true });
			}
		},
	);

	reads('ci')('checks for the file @vscode/test-electron writes into a build, in the folder it names', ({ ci: job }) => {
		// Read from the library's own module, as `stableReleases.test.ts` reads the address of the update service: a name of this file's own
		// could drift from the download's, and the check would then find nothing — or less than a whole build —, with nothing red on GitHub.
		// Red after a bump of the library means read its `download` again and remake the reading — the name of the file, the folder of a
		// build, the cache and three lines of it —, and with it, where what the library writes has changed, the step's check and this
		// file's own names of the file. The library gets no rule in `.github/dependabot.yml` (INFRA-116): that red is the signal to
		// read the library again, not to pin it.
		const library = read('node_modules/@vscode/test-electron/out/download.js');
		const marker = /const COMPLETE_FILE_NAME = '([^']+)'/.exec(library)?.[1];
		const folder = /`(vscode-)\$\{platform\}(-)\$\{version\.id\}`/.exec(library); // the library's template, inside its backticks
		// The folder the builds are kept in, under the extension's root.
		const cache = /exports\.defaultCachePath = path\.resolve\(extensionRoot, '([^']+)'\)/.exec(library)?.[1];
		expect(marker, 'the name of the file, as the library spells it').toBeDefined();
		expect(folder, "the name of a build's folder, as the library spells it").toBeDefined();
		expect(cache, 'the folder the builds are kept in, as the library spells it').toBeDefined();
		// The file is written into the folder of the build once its extraction has ended — a download that failed or was cut off leaves
		// neither —, and a build is run only where the file is: so a folder without it is not a whole build.
		const extracted = library.indexOf('await unzipVSCode(reporter, downloadedPath, platform, download)');
		const written = library.indexOf("await fs.promises.writeFile(path.join(downloadedPath, COMPLETE_FILE_NAME), '')");
		expect(extracted, 'the extraction of the build, as the library spells it').toBeGreaterThan(-1);
		expect(written, 'where the library writes the file').toBeGreaterThan(extracted);
		expect(library).toContain('if (fs.existsSync(path.join(downloadedPath, COMPLETE_FILE_NAME)))');
		const check = job.steps.find((step) => step.run?.includes('is-complete'))?.run ?? '';
		expect(check, 'the step that checks the build').not.toBe('');
		expect(check).toContain(`${cache}/${folder?.[1]}*${folder?.[2]}"$BUILD"/${marker}`);
	});

	reads('ci', 'floor', 'windows')('only calls npm scripts that exist in package.json', ({ ci: job, floor, windows }) => {
		const called = npmScripts(job);
		expect(called).toEqual(expect.arrayContaining(['check', 'test:ext']));
		expect(npmScripts(floor)).toEqual(expect.arrayContaining(['compile', 'test:ext:floor']));
		expect(npmScripts(windows)).toEqual(expect.arrayContaining(['check', 'test:ext']));
		for (const script of [...called, ...npmScripts(floor), ...npmScripts(windows)]) {
			expect(scripts, `npm run ${script}`).toHaveProperty(script);
		}
	});

	reads('ci')('gives up on a job after 30 minutes', ({ ci: job }) => {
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
