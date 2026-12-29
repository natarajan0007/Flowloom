export const SAMPLES = {
  mermaid: {
    name: 'Mermaid',
    hint: 'Flowcharts, sequences and ER',
    file: 'sample.mmd',
    text: `flowchart LR
  A[Customer calls] --> B{Known number?}
  B -- Yes --> C[Greet by name]
  B -- No --> D[Ask for plate]
  C --> E[Book appointment]
  D --> E
  E --> F[(Calendar)]
`,
  },
  loom: {
    name: 'Loom diagram',
    hint: 'Our format for system maps',
    file: 'sample.loom',
    text: `# Indented lines describe the node above them.
title: Checkout flow

group Clients
  web: Web app | Next.js
  mobile: Mobile app | iOS
end

api: Checkout API | services/checkout
  note: Turns a cart into a paid order.
  note: Runs the fraud check before every charge.
  link: https://example.com/docs/checkout
  owner: Payments team

group Payments
  pay: Payment service | charge, refund
  fraud: Fraud check | before every charge
end

group Data
  db: Orders DB | Postgres
  bus: Event bus | order events
end

web -> api
mobile -> api
api -> fraud: check
api -> pay: charge
api -> db: write
api --> bus: publish
`,
  },
  json: {
    name: 'JSON',
    hint: 'Objects, arrays and nested data',
    file: 'order.json',
    text: `{
  "id": "A-1042",
  "status": "paid",
  "customer": {
    "name": "Mina Park",
    "plan": "pro"
  },
  "items": [
    { "sku": "TD-01", "qty": 2 },
    { "sku": "TD-07", "qty": 1 },
    { "sku": "TD-12", "qty": 4 }
  ],
  "tags": ["web", "priority"]
}
`,
  },
  yaml: {
    name: 'YAML',
    hint: 'Config files and pipelines',
    file: 'pipeline.yaml',
    text: `name: build-and-ship
on:
  push:
    branches: [main]
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: npm test
  deploy:
    needs: test
    environment: production
    steps:
      - run: ./deploy.sh
`,
  },
  xml: {
    name: 'XML',
    hint: 'Markup and structured documents',
    file: 'catalog.xml',
    text: `<?xml version="1.0"?>
<catalog updated="2026-12-01">
  <book id="bk101" lang="en">
    <author>Rivera, Sam</author>
    <title>Field Notes</title>
    <price currency="EUR">24.95</price>
  </book>
  <book id="bk102" lang="de">
    <author>Weber, Kim</author>
    <title>Signal und Rauschen</title>
    <price currency="EUR">18.00</price>
  </book>
</catalog>
`,
  },
  csv: {
    name: 'CSV',
    hint: 'Tables and spreadsheets',
    file: 'agents.csv',
    text: `agent,language,calls,contained
Booking,de,1240,71%
Status,de,860,83%
Booking,fr,310,64%
Handover,en,95,12%
`,
  },
  jsonl: {
    name: 'JSONL',
    hint: 'One record per line, logs',
    file: 'events.jsonl',
    text: `{"time":"09:00:01","event":"call_started","session":"s-1"}
{"time":"09:00:04","event":"intent","session":"s-1","data":{"name":"book","score":0.94}}
{"time":"09:01:12","event":"booking_saved","session":"s-1","data":{"slot":"2026-12-30T10:00"}}
{"time":"09:01:20","event":"call_ended","session":"s-1"}
`,
  },
};
