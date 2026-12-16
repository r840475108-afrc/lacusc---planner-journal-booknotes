# lacusc benchmarks

Automated speed tests for the planner. They load a realistic amount of data, repeat real actions
(switching views, tapping days, adding and ticking tasks, writing with the Pencil) and record
where the time goes.

```
pip install playwright && python -m playwright install chromium
python bench/bench.py                   # 0, 300 and 1500 entries, CPU slowed 4x like a phone
python bench/bench.py index.html 1500   # one size
python bench/persist_test.py            # checks saving survives a reload
```

`bench.py` prints, for each data size: time per action (ms, until the screen has painted), how fast
Pencil moves are handled, and the functions using the most time (CPU profile). It also writes
`report.json`, so two versions can be compared.

For the real device, connect the iPad by cable, then on the Mac open Safari → Develop → [iPad] → lacusc
and use the Timelines tab.
