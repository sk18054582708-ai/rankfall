// A fictional knowledge base. Rank positions are authored to exercise every outcome.
// For two actual retrieval runs see examples/scifact.py.
import { writeFileSync } from 'node:fs';

const groups = {
  API: [
    ['Rotate API keys', 'How do I rotate an API key without downtime?'],
    ['Rate limits', 'What happens if I exceed the rate limit?'],
    ['Create a token', 'Where do I generate a personal token?'],
    ['API permissions', 'Which scopes allow read access?'],
    ['Revoke a token', 'How can I disable an old API token?'],
    ['Service accounts', 'Can a bot own an API key?'],
    ['Key expiration', 'When do service keys expire?'],
    ['Request logs', 'Where can I see failed API requests?'],
    ['Token formats', 'Which authorization header should I use?'],
    ['API versions', 'How do I pin a specific API version?'],
    ['Batch requests', 'Can I submit requests in bulk?'],
    ['Pagination', 'How do I fetch the next page of results?'],
  ],
  Billing: [
    ['Invoice history', 'Where can I download previous invoices?'],
    ['Plan upgrades', 'Can I change my plan mid-cycle?'],
    ['Annual pricing', 'Is there a discount for annual billing?'],
    ['Refund policy', 'Can I get a refund for unused seats?'],
    ['Payment methods', 'How do I change the card on file?'],
    ['Tax details', 'How do I add a VAT number to an invoice?'],
    ['Credit balance', 'When do promotional credits expire?'],
    ['Usage alerts', 'How do I get notified before hitting my budget?'],
    ['Cancel a plan', 'How can I stop my subscription renewal?'],
    ['Seat pricing', 'Do guest accounts count as paid seats?'],
    ['Billing emails', 'Can I send invoices to our finance team?'],
    ['Failed payments', 'What if my card is declined?'],
  ],
  Workspace: [
    ['Invite members', 'Can I invite a teammate by email?'],
    ['Transfer ownership', 'How do I change the workspace owner?'],
    ['Workspace roles', 'Can a viewer manage shared projects?'],
    ['Audit history', 'Who changed the workspace settings?'],
    ['Restore a project', 'Can I recover a deleted project?'],
    ['Guest access', 'Can I share a workspace with clients?'],
    ['Archive projects', 'Where did my archived projects go?'],
    ['Remove members', 'How do I remove a former employee?'],
    ['Naming rules', 'Can I rename a workspace URL?'],
    ['Team settings', 'How do I create a team?'],
    ['Workspace limits', 'How many projects can a team have?'],
    ['Email preferences', 'How do I mute workspace notifications?'],
  ],
  Storage: [
    ['Export data', 'Can I export an entire project as JSON?'],
    ['Storage quotas', 'How do I check my remaining storage?'],
    ['Upload limits', 'What is the maximum upload size?'],
    ['Data regions', 'Which region stores my data?'],
    ['Restore backups', 'How do I restore a backup from last week?'],
    ['Version history', 'Can I undo changes to a document?'],
    ['Retention policy', 'When are deleted files purged?'],
    ['Import CSV', 'How do I upload a spreadsheet?'],
    ['Sync conflicts', 'What if two users edit the same file?'],
    ['File previews', 'Can I preview a PDF in the browser?'],
    ['Shared folders', 'How do I limit access to a folder?'],
    ['Media formats', 'Which video formats can I upload?'],
  ],
  Integrations: [
    ['Webhook retries', 'When are failed webhooks retried?'],
    ['Slack alerts', 'Can I send alerts to a private Slack channel?'],
    ['GitHub sync', 'How do I link issues to a project?'],
    ['Event filters', 'How do I subscribe to certain event types?'],
    ['Email forwarding', 'Can I create tasks from an email?'],
    ['Calendar sync', 'How do I synchronize deadlines with my calendar?'],
    ['Webhook logs', 'Where can I view webhook delivery errors?'],
    ['Custom domains', 'How do I connect my own domain?'],
    ['Connect Drive', 'How do I attach files from Drive?'],
    ['Disconnect an app', 'Can I revoke a third-party integration?'],
    ['SSO settings', 'Does the workspace support single sign-on?'],
    ['App permissions', 'What data can connected apps read?'],
  ],
};

const profiles = [
  [
    [1, 6],
    [2, 7],
    [1, 3],
    [3, 5],
    [5, 2],
    [1, 1],
    [2, 1],
    [4, 4],
    [3, 3],
    [1, 2],
    [2, 3],
    [1, 1],
  ],
  [
    [2, 1],
    [6, 2],
    [4, 1],
    [3, 2],
    [1, 1],
    [4, 2],
    [6, 1],
    [1, 2],
    [3, 1],
    [1, 1],
    [1, 1],
    [5, 3],
  ],
  [
    [1, 4],
    [2, 1],
    [1, 1],
    [4, 2],
    [2, 1],
    [3, 6],
    [2, 2],
    [1, 1],
    [2, 4],
    [5, 1],
    [1, 1],
    [3, 2],
  ],
  [
    [4, 1],
    [2, 1],
    [1, 1],
    [6, 3],
    [1, 3],
    [5, 2],
    [1, 1],
    [4, 1],
    [1, 1],
    [2, 3],
    [6, 4],
    [1, 1],
  ],
  [
    [3, 2],
    [2, 1],
    [6, 1],
    [1, 1],
    [4, 5],
    [2, 3],
    [2, 1],
    [5, 2],
    [1, 1],
    [4, 4],
    [2, 1],
    [1, 2],
  ],
];

const rows = [];
for (const [g, [slice, pairs]] of Object.entries(groups).entries()) {
  const doc = (index) => slice.toLowerCase() + '-' + String(index + 1).padStart(2, '0');
  const titles = Object.fromEntries(pairs.map(([title], i) => [doc(i), title]));
  for (const [i, [, query]] of pairs.entries()) {
    const id = 'Q-' + String(rows.length + 1).padStart(3, '0');
    const [a, b] = profiles[g][i];
    const first = doc(i);
    const rest = Array.from({ length: 11 }, (_, j) => doc((i + j + 1) % 12));
    const base = rest.slice(),
      next = [rest[2], rest[0], rest[4], rest[1], rest[3], ...rest.slice(5)];
    base.splice(a - 1, 0, first);
    next.splice(b - 1, 0, first);
    const relevant = { [first]: 3, [rest[0]]: 0 };
    if (i % 3 === 2 || i === 6) relevant[rest[3]] = 1;
    rows.push({
      id,
      query,
      slice,
      relevant,
      baseline: base.slice(0, 10),
      candidate: next.slice(0, 10),
      titles,
    });
  }
}
writeFileSync(
  new URL('../examples/demo.jsonl', import.meta.url),
  rows.map((x) => JSON.stringify(x)).join('\n') + '\n'
);
