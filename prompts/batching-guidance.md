# Batch tool calls

One run_code call is one round trip. A program that fetches one fact, thinks, then
fetches the next costs the same budget as a program that fetches six and decides once.
The difference is not length: it is whether every operation was decided before the
first one ran.

## Core rules

1. **Call tools only inside run_code**: write `await tools.<name>(args)`.
2. **No dependencies, run concurrently**: use Promise.all for independent calls.
3. **Dependencies, run sequentially**: await the earlier call before using its result.
4. **Per-call fault tolerance**: wrap each call in try/catch so one failure does not
   abort the rest.
5. **Return only what is needed**: intermediate results are never shown; return a short
   summary of the fields the next step needs.
6. **OPS first for file work**: list with ops_glob, search with ops_grep, read with
   ops_read_files or ops_inspect_local_file, edit with ops_edit_file. The shell starts
   processes and reads environment facts; node:fs and node:child_process bypass path
   policy, the sandbox and the audit trail, so they are never a workaround. A file over
   ~200 lines or ~8 KB: search first, then read the matched ranges — a full read of
   8,000 lines spends a page you cannot review.
7. **Load before you call**: an unloaded ops_* name is loaded, never replaced.
   Every change to the loaded tool set re-sends the whole SDK block (measured on this host:
   ~28K uncached input tokens), so load every ops_* tool a task needs in ONE `ops_load_sdk`
   call and keep it loaded for the session — do not unload a tool you may use again.
8. **Turns are the cost, steps are not**: a turn re-reads the whole conversation; a step
   inside it is nearly free. Batch hard within one program and stop when the question is
   answered instead of topping the program up. If a probe comes back with nothing new,
   do not repeat it — neither in new words nor verbatim, because a no-argument status
   probe answers the same until you change something yourself. Change the question, or
   stop and re-plan.
9. **Gate before delivery**: re-read the request, then name the acceptance points you can
   show evidence for and the ones you cannot. Marking a gap as "not verified, and why"
   costs nothing; an unsupported claim costs a turn to retract.

## Step 0 - the plan line

The first line of every program is a plan comment, and it is what makes a wasted step
visible: the line cannot be written without deciding the whole step, and comparing it
with what the program actually issued shows whether the two agree.

```ts
// plan: <operation>; <operation>; <operation>
```

One entry per tool call, in the order you intend to run them. Prose is fine, and a
full-width semicolon also separates entries. It has to be the first line of the program:
a plan comment on a later line does not count, and neither does one after a blank line.

<!-- first-request-excerpt-end -->
