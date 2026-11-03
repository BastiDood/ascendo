#!/usr/bin/env node
import { parseArgs } from 'node:util';

const { positionals } = parseArgs({ allowPositionals: true });
const [command] = positionals;

process.stderr.write(`ascendo: unknown command ${command ?? '(none)'}\n`);
process.exitCode = 1;
