/* eslint-disable no-restricted-syntax */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

/**
 * `scripts/validate-env.js` is top-level code that ends in `process.exit`, so it
 * is exercised by running it. It already takes an env file path as argv[2].
 * Vitest's `include` only covers `src/`, so this test lives here rather than
 * beside the script.
 */
const root = resolve(__dirname, '../../..');
const script = join(root, 'scripts/validate-env.js');

let dir;

beforeAll(() => {
	dir = mkdtempSync(join(tmpdir(), 'validate-env-'));
});

afterAll(() => {
	rmSync(dir, { recursive: true, force: true });
});

/** Runs the validator against `contents`, returning its output and exit code. */
function validate(contents) {
	const envPath = join(dir, `${Math.random().toString(36).slice(2)}.env`);
	writeFileSync(envPath, contents);
	try {
		return { code: 0, output: execFileSync('node', [script, envPath], { encoding: 'utf-8' }) };
	} catch (err) {
		return { code: err.status, output: err.stdout ?? '' };
	}
}

// Derived from .env.example, minus every Sidecar line, so each test can vary
// the Sidecar config alone without hand-maintaining the list of required vars.
const BASE =
	readFileSync(join(root, '.env.example'), 'utf-8')
		.split('\n')
		.filter((line) => !/^\s*(PRIVATE_SIDECAR_|PRIVATE_OBACO_|PRIVATE_REGION_ID)/.test(line))
		.join('\n') + '\n';

describe('validate-env logo', () => {
	const withLogo = (value) =>
		validate(BASE.replace(/^PUBLIC_OBA_LOGO_URL=.*$/m, `PUBLIC_OBA_LOGO_URL="${value}"`));

	it('can be a file that Wayfinder serves', () => {
		expect(withLogo('/oba-logo.svg')).toMatchObject({ code: 0 });
	});

	it('still has to be an address otherwise', () => {
		expect(withLogo('oba-logo.svg').output).toContain('PUBLIC_OBA_LOGO_URL: invalid URL');
		expect(withLogo('//oba-logo.svg').code).not.toBe(0);
	});
});

describe('validate-env in Pocket mode', () => {
	const POCKET = [
		'PUBLIC_POCKET_BUCKET_URL="https://bucket.example/"',
		'PUBLIC_POCKET_RELAY_URL="https://relay.example/"'
	];
	const ONE_REGION =
		/^(PRIVATE_OBA_API_KEY|PUBLIC_OBA_(REGION_CENTER_LAT|REGION_CENTER_LNG|REGION_NAME|SERVER_URL|TIMEZONE))=/;
	const NO_SERVER = BASE.split('\n')
		.filter((line) => !ONE_REGION.test(line))
		.join('\n');

	it('needs no OneBusAway server, region name, region center, timezone or key', () => {
		expect(validate([NO_SERVER, ...POCKET].join('\n'))).toMatchObject({ code: 0 });
	});

	it('accepts them left empty', () => {
		const emptied = BASE.replace(new RegExp(ONE_REGION.source + '.*$', 'gm'), '$1=""');
		const { code, output } = validate([emptied, ...POCKET].join('\n'));

		expect(code).toBe(0);
		expect(output).not.toContain('empty');
	});

	it('still needs them with only one of the two addresses', () => {
		const { code, output } = validate([NO_SERVER, POCKET[0]].join('\n'));

		expect(code).toBe(1);
		expect(output).toContain('PUBLIC_POCKET_RELAY_URL: required when PUBLIC_POCKET_BUCKET_URL');
		expect(output).toContain('PUBLIC_OBA_SERVER_URL: missing (required)');
	});

	it('still needs them when a server is set, which Pocket mode gives way to', () => {
		const { code, output } = validate(
			[NO_SERVER, ...POCKET, 'PUBLIC_OBA_SERVER_URL="https://api.example/"'].join('\n')
		);

		expect(code).toBe(1);
		expect(output).toContain('PUBLIC_OBA_TIMEZONE: missing (required)');
	});
});

describe('validate-env deprecated aliases', () => {
	it('accepts a deprecated name and asks for the rename', () => {
		const { code, output } = validate(
			`${BASE}PRIVATE_OBACO_API_BASE_URL=https://onebusaway.co/api/v1\nPRIVATE_REGION_ID=7\n`
		);

		expect(code).toBe(0);
		expect(output).toContain('PRIVATE_OBACO_API_BASE_URL: deprecated, rename to');
	});

	it('does not report a deprecated name as unknown', () => {
		const { output } = validate(`${BASE}PRIVATE_OBACO_API_BASE_URL=https://onebusaway.co/api/v1\n`);

		expect(output).not.toContain('not defined in env-schema.json');
	});

	it('says a deprecated name is ignored when its replacement is set', () => {
		const { output } = validate(
			`${BASE}PRIVATE_SIDECAR_API_BASE_URL=https://sidecar.onebusaway.org/api/v1\n` +
				`PRIVATE_SIDECAR_REGION_ID=3\nPRIVATE_OBACO_API_BASE_URL=https://onebusaway.co/api/v1\n`
		);

		expect(output).toContain('deprecated and ignored');
	});

	it('does not fail the build on a superseded alias holding a bad value', () => {
		const { code, output } = validate(
			`${BASE}PRIVATE_SIDECAR_API_BASE_URL=https://sidecar.onebusaway.org/api/v1\n` +
				`PRIVATE_SIDECAR_REGION_ID=3\nPRIVATE_OBACO_API_BASE_URL=notaurl\n`
		);

		expect(code).toBe(0);
		expect(output).not.toContain('invalid URL');
	});

	it('still validates a deprecated name that is the one taking effect', () => {
		const { code, output } = validate(
			`${BASE}PRIVATE_OBACO_API_BASE_URL=notaurl\nPRIVATE_REGION_ID=7\n`
		);

		expect(code).toBe(1);
		expect(output).toContain('invalid URL');
	});

	it('stays quiet about a deprecated name that is present but empty', () => {
		const { output } = validate(`${BASE}PRIVATE_REGION_ID=\n`);

		expect(output).not.toContain('PRIVATE_REGION_ID: deprecated');
	});
});

describe('validate-env requiredWith', () => {
	it('rejects a Sidecar base URL with no region ID', () => {
		const { code, output } = validate(
			`${BASE}PRIVATE_SIDECAR_API_BASE_URL=https://sidecar.onebusaway.org/api/v1\n`
		);

		expect(code).toBe(1);
		expect(output).toContain(
			'PRIVATE_SIDECAR_REGION_ID: required when PRIVATE_SIDECAR_API_BASE_URL is set'
		);
	});

	it('accepts a region ID supplied only under its deprecated name', () => {
		const { code } = validate(
			`${BASE}PRIVATE_SIDECAR_API_BASE_URL=https://sidecar.onebusaway.org/api/v1\nPRIVATE_REGION_ID=7\n`
		);

		expect(code).toBe(0);
	});

	it('does not require a region ID when no base URL is set', () => {
		const { code } = validate(BASE);

		expect(code).toBe(0);
	});
});

describe('validate-env number validation', () => {
	it('rejects non-integer values when integer is true', () => {
		const { code, output } = validate(`${BASE}PUBLIC_OBA_AUTO_EXTEND_MAX_MINUTES=100.5\n`);

		expect(code).toBe(1);
		expect(output).toContain(
			'PUBLIC_OBA_AUTO_EXTEND_MAX_MINUTES: expected an integer, got "100.5"'
		);
	});

	it('rejects numbers above maximum', () => {
		const { code, output } = validate(`${BASE}PUBLIC_OBA_AUTO_EXTEND_MAX_MINUTES=1000\n`);

		expect(code).toBe(1);
		expect(output).toContain('PUBLIC_OBA_AUTO_EXTEND_MAX_MINUTES: 1000 is above maximum 720');
	});

	it('rejects numbers below minimum', () => {
		const { code, output } = validate(`${BASE}PUBLIC_OBA_AUTO_EXTEND_MAX_MINUTES=20\n`);

		expect(code).toBe(1);
		expect(output).toContain('PUBLIC_OBA_AUTO_EXTEND_MAX_MINUTES: 20 is below minimum 35');
	});

	it('accepts valid integers within range', () => {
		const { code } = validate(`${BASE}PUBLIC_OBA_AUTO_EXTEND_MAX_MINUTES=120\n`);

		expect(code).toBe(0);
	});
});

describe('validate-env shipped example', () => {
	it('validates .env.example cleanly', () => {
		const output = execFileSync('node', [script, join(root, '.env.example')], {
			encoding: 'utf-8'
		});

		expect(output).toContain('variables validated');
	});
});
