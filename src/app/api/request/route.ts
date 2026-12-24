import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { ReplySchema, RequestSchema, requestProblem, stringsIn } from '@/lib/utils/request-schema';

export const dynamic = 'force-dynamic';

/**
 * The only place this app talks to Claude (2026-12-24, her pick and her OK for
 * resident names and schedules). Off until ANTHROPIC_API_KEY is in .env.local
 * (`npm run set-key`). It proposes edits only; the page checks them, shows them
 * and saves them if she approves. Nothing is logged here.
 */
const MODEL = 'claude-opus-5-6';

const SYSTEM = `You turn a chief resident's request into edits to an OB/GYN team's daily assignment plan.

You get the people, and for each day the places (rounding, pagers, OR rooms, clinics, overnight) with who is on them. Answer with the smallest set of edits that does exactly what was asked, and nothing more.

- Use only the dates, person ids, services and place keys listed. A weekday means the next listed date with that name; "today" is given.
- "Swap" two people means the swap edit. For one room or pager only, use place edits.
- Someone sick, on leave or away is "out". Do not choose who covers unless the request says who; mention the gap in your reply.
- A text edit replaces the whole line, so keep the parts of the current line that should stay.
- The email is rebuilt from the plan by itself. A request to redo it needs no edit.
- If the request is unclear, names someone or somewhere not listed, or needs something these edits cannot do, return no edits and say in the reply what is missing. Never guess between two people.
- Write the reply in plain words with people's names, not ids or keys.`;

const isOn = () => !!process.env.ANTHROPIC_API_KEY?.trim();

/** Only this app's own pages may use her key, not another site open in the browser. */
const fromThisApp = (req: Request) => req.headers.get('sec-fetch-site') === 'same-origin';

const fail = (error: string, status: number) => Response.json({ error }, { status });

export async function GET() {
  return Response.json({ on: isOn() });
}

export async function POST(req: Request) {
  if (!fromThisApp(req)) return fail('Not allowed.', 403);
  if (!isOn()) return fail('Requests are off: no key is set.', 503);

  const parsed = RequestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail('That request could not be read. Reload the page and try again.', 400);
  const { text, payload } = parsed.data;
  // Checked in the browser too. Stop here as well, before anything leaves this Mac.
  for (const s of [text, ...stringsIn(payload)]) {
    const problem = requestProblem(s);
    if (problem) return fail(problem, 400);
  }

  try {
    const client = new Anthropic({ timeout: 60_000, maxRetries: 1 });
    const message = await client.beta.messages.parse({
      model: MODEL,
      max_tokens: 16000,
      system: SYSTEM,
      output_config: { effort: 'medium', format: betaZodOutputFormat(ReplySchema) },
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      messages: [{ role: 'user', content: `Plan:\n${JSON.stringify(payload)}\n\nRequest:\n${text}` }],
    });
    if (message.stop_reason !== 'end_turn' || !message.parsed_output) return fail('Claude could not answer that one. Try wording it differently.', 502);
    return Response.json(message.parsed_output);
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return fail('Anthropic did not accept the key. Run "npm run set-key" again with a working key.', 502);
    if (e instanceof Anthropic.RateLimitError) return fail('Too many requests, or the monthly limit is reached. Try again later or check the limit in the Claude Console.', 502);
    if (e instanceof Anthropic.APIConnectionError) return fail('Could not reach Anthropic. Check the internet connection.', 502);
    if (e instanceof Anthropic.APIError) return fail(e.status === 402 ? 'The Anthropic account needs billing set up or more credit.' : `Anthropic returned an error (${e.status ?? 'unknown'}). Try again in a minute.`, 502);
    return fail('The answer could not be read. Try again.', 502);
  }
}
