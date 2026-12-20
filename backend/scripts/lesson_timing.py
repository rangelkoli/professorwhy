"""Report fresh lesson generation timings."""
import asyncio, json, time
from pathlib import Path
from dotenv import load_dotenv
from agent import graph
from app import main
load_dotenv()

TOPIC = {'title': 'How Wi-Fi delivers a message', 'objective': 'Use one worked example: Maya sends the word Hi from her phone through the home access point to her laptop on the same network.'}
GOAL = 'Understand local message delivery'

async def timed(coro, store):
    start = time.monotonic()
    try:
        result = await asyncio.wait_for(coro, timeout=120)
        store(result)
        return time.monotonic() - start
    except Exception as exc:
        raise RuntimeError(type(exc).__name__ + ': ' + str(exc))

async def run():
    began = time.monotonic()
    timings = {}
    plan = {}
    timings['plan + chunk 1'] = await timed(graph.plan_turn(GOAL, TOPIC), lambda r: plan.update(reply=r))
    lesson = main._plan_draft(plan['reply'], 'standard')
    print(f'plan + chunk 1  {timings["plan + chunk 1"]:6.2f}s')
    for n, chunk in enumerate(lesson['chunks'][1:], 2):
        reply = {}
        name = f'chunk {n}'
        start_time = time.monotonic()
        try:
            timings[name] = await timed(
                graph.chunk_turn(GOAL, main.lesson_topic(TOPIC), plan['reply'], chunk['id']),
                lambda r: reply.update(value=r),
            )
            items, teachback, next_ = main._chunk_items(reply['value'], chunk['id'], n == len(lesson['chunks']))
            lesson = main.usable_lesson(main.db._with_chunk(lesson, chunk['id'], items, teachback, next_), 'standard', True).stored()
            print(f'{name:17}{time.monotonic()-start_time:6.2f}s')
        except Exception as exc:
            Path('/tmp/pw-'+chunk['id']+'.json').write_text(json.dumps(reply['value']))
            print(f'{name:17}{time.monotonic()-start_time:6.2f}s rejected:', exc)
    for name, seconds in timings.items(): print(f'{name:17}{seconds:6.2f}s')
    print(f'{"total":17}{time.monotonic()-began:6.2f}s')

asyncio.run(run())
