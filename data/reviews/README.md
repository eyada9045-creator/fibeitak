# Review log

One file per job, `data/reviews/<slug>.json`. The job page renders it as "Review history" / "سجل المراجعة".

```json
{
  "slug": "company-role",
  "entries": [
    {
      "ts": "2026-12-30T09:36:00+02:00",
      "check": "apply_link",
      "outcome": "ok",
      "url": "https://job-boards.greenhouse.io/company/jobs/123",
      "method": "http",
      "note": "HTTP 200"
    }
  ]
}
```

Rules, enforced by the build audit:

1. Append, never rewrite. A new entry is a new object in `entries`; older entries stay as they are. Keep the array sorted by `ts` ascending.
2. An entry is written only when a check actually ran against the source. No entry for a job you did not open.
3. `url` is the URL that was checked: the employer's application page or ad. It must not be a masar.us.ci address, and the build fails if it is.
4. `check` is `apply_link` (the application URL answered) or `ad_open` (the ad was read and is still published).
5. `outcome` is `ok`, `blocked`, `dead` or `changed`. If the host refuses the request (403, 429, a bot wall), record `blocked` and do not report it as verified; open it through the reader and add a second entry with `method: "reader"` and the outcome you actually observed.
6. `method` is `http` or `reader`. `note` is short and factual, for example `HTTP 200` or `host refused the automated request`.
7. A job with no entries renders no block. That is honest: nothing has been checked yet.
