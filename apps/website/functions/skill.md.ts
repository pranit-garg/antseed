// /skill.md?ref=<code>: counts the fetch per creator code, then serves the static file. See ../functions-lib/count-fetch.ts.
import {countFetch} from '../functions-lib/count-fetch';

export const onRequest = (context) => countFetch(context, 'skill_fetch');
