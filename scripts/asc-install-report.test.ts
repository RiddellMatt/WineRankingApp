// The weekly "installs by source and campaign" read (scripts/asc/install_report.py, #538),
// against made-up answers in the shape Apple documents. It has not run against Apple.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import test from 'node:test'

const SETUP = `
import gzip, io, json, sys, types, contextlib
sys.path.insert(0, 'scripts/asc')
sys.modules['jwt'] = types.SimpleNamespace(encode=lambda *a, **k: 'KEY')  # only the build machine has it
import install_report as r, asc_request as a

HEAD = ['Date','App Name','App Apple Identifier','Download Type','Source Type','Campaign','Counts']
def file(*rows, head=HEAD):
    lines = ['\\t'.join(head)] + ['\\t'.join(str(dict(zip(HEAD, x))[h]) for h in head) for x in rows]
    return gzip.compress('\\n'.join(lines).encode())
def row(day, kind, source, n, campaign='', app='42'):
    return (day, 'Decanti', app, kind, source, campaign, n)

REQUEST = {'id': 'REQ', 'attributes': {'accessType': 'ONGOING', 'stoppedDueToInactivity': False}}
STANDARD, DETAILED = ({'id': i, 'attributes': {'name': 'App Downloads ' + n, 'category': 'COMMERCE'}} for i, n in (('STD', 'Standard'), ('DET', 'Detailed')))
def made(*days): return [{'id': d, 'attributes': {'processingDate': d}} for d in days]
answers = {
    '/v1/apps/42/analyticsReportRequests': [REQUEST],
    '/v1/analyticsReportRequests/REQ/reports': [STANDARD, DETAILED],
    '/v1/analyticsReports/STD/instances': made('2027-02-10', '2027-02-09', '2027-02-08'),
    '/v1/analyticsReports/DET/instances': made('2027-02-05', '2027-01-29'),
}
files = {
    '2027-02-08': [file(row('2027-02-06', 'First-time Download', 'App Store search', 99))],
    '2027-02-09': [file(row('2027-02-07', 'First-time download', 'App Store search', 5), row('2027-02-08', 'First-time download', 'App Store search', 1))],
    # The 8th again, now finished, in two pieces with the columns moved.
    '2027-02-10': [file(row('2027-02-08', 'First-time download', 'App Store search', 7), row('2027-02-08', 'Auto-update', 'App Store search', 500), head=HEAD[::-1]),
                   file(row('2027-02-08', 'Redownload', 'Web referrer', 2), row('2027-02-08', 'First-time download', 'Web referrer', 3, app='7'), row('2027-02-09', 'First-time download', 'App Store search', 40))],
    '2027-02-05': [file(row('2027-01-25', 'First-time download', 'App referrer', 12, 'instagram_bio'), row('2027-01-25', 'Redownload', 'App referrer', 1, 'instagram_bio'), row('2027-01-25', 'First-time download', 'App Store search', 30))],
}
asked = []
def get(path):
    asked.append(path)
    base, _, query = path.partition('?')
    if base.endswith('/segments'):
        day = base.split('/')[3]
        return {'data': [{'id': str(i), 'attributes': {'url': f'https://files/{day}/{i}'}} for i in range(len(files[day]))]}
    data = answers[base]
    # Two to a page, to prove the pages are followed.
    at = int(query.partition('cursor=')[2] or 0)
    more = {'next': f'{base}?cursor={at + 2}'} if at + 2 < len(data) else {}
    return {'data': data[at:at + 2], 'links': more}
def download(url):
    day, i = url.split('/')[-2:]
    return files[day][int(i)]
def read(days=2): return r.InstallReport(get, download, '42').read(days)
`
const python = (body: string) => execFileSync('python3', ['-c', SETUP + body], { encoding: 'utf8' }).trim()

test('installs by source: finished days only, newest file wins a day, no updates and no other app', () => {
  const { by_source } = JSON.parse(python('print(json.dumps(read()))'))
  assert.deepEqual(by_source, {
    from: '2027-02-07', to: '2027-02-08', days_without_data: [],
    installs: { 'App Store search': { first: 12, again: 0 }, 'Web referrer': { first: 0, again: 2 } },
  })
})

test('installs by campaign: the newest finished week, with installs that used no link', () => {
  const { by_campaign } = JSON.parse(python('print(json.dumps(read()))'))
  assert.deepEqual(by_campaign, {
    from: '2027-01-25', to: '2027-01-31',
    installs: { '(no campaign link)': { first: 30, again: 0 }, instagram_bio: { first: 12, again: 1 } },
  })
})

test('days Apple has no data for are named, not counted as zero', () => {
  assert.match(python('print(r.as_text(read(4)))'), /No data from Apple for: 2027-02-05$/m)
})

test('no request, a stopped one, a renamed report, a missing column or no files yet: says which', () => {
  const failing = (change: string) => python(`${change}
try: print(read())
except r.ReportError as e: print(e)`)
  assert.match(failing(`answers['/v1/apps/42/analyticsReportRequests'] = []`), /nobody has asked Apple for it.*needs the owner's approval.*'ONGOING'/s)
  assert.match(failing(`REQUEST['attributes']['stoppedDueToInactivity'] = True`), /Apple stopped it/)
  assert.match(failing(`STANDARD['attributes']['name'] = 'Renamed'`), /It lists: \['app downloads detailed', 'renamed'\]/)
  assert.match(failing(`files['2027-02-10'] = [file(head=['Date', 'Counts'])]`), /no \['app apple identifier', 'download type', 'source type'\] column/)
  assert.equal(
    python(`answers['/v1/analyticsReports/STD/instances'] = answers['/v1/analyticsReports/DET/instances'] = []\nprint(r.as_text(read()))`),
    'Installs by source type: Apple has no file yet.\nInstalls by campaign link: Apple has no file yet.',
  )
})

test('asc-ops runs it as a read: GET only, no key to the file host, no file links in the log', () => {
  const out = python(`
import os, urllib.request
calls, opened = [], []
a.token = lambda: 'KEY'
def call(method, url, body, auth):
    calls.append((method, body, auth))
    return 200, get(url.removeprefix(a.BASE))
a.call = call
def urlopen(req, timeout):
    opened.append(req)
    return contextlib.closing(io.BytesIO(download(req)))
urllib.request.urlopen = urlopen
def run(entry):
    os.environ['ASC_REQUESTS'] = json.dumps([entry])
    log = io.StringIO()
    with contextlib.redirect_stdout(log), contextlib.redirect_stderr(log): code = a.main()
    return code, log.getvalue()
code, log = run({'report': 'installs', 'app': '42', 'days': 2})
assert {c[0] for c in calls} == {'GET'} and all(c[1] is None and c[2] == 'KEY' for c in calls)
assert opened and all(isinstance(u, str) for u in opened), 'a plain link, so no Authorization header'
assert 'https://files' not in log and 'KEY' not in log
print(code, 'instagram_bio: 12 / 1' in log, '=== ASC done' in log)
for bad in ({'report': 'sales', 'app': '42'}, {'report': 'installs'}, {'report': 'installs', 'app': '42', 'days': 0}): print(run(bad)[0])
a.call = lambda *x: (403, {'errors': []})
code, log = run({'report': 'installs', 'app': '42'})
print(code, 'status 403' in log, 'ASC stopped at request 0' in log)
`)
  assert.equal(out, '0 True True\n2\n2\n2\n1 True True')
})
