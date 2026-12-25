export const webhookIntro = [
  'A playground for async sync reliability and deduplication, basically what happens when a payment system sends your app the same event more than once.',
  'Claude Code writes most of my code now, so I had Claude build this one to keep myself sharp on the design and the logic behind it.',
  'Run "Duplicate Retry Storm", turn off "Enforce idempotency key", press "Send webhook" and watch it bleed.',
];

export const webhookLessons = {
  title: 'What I got wrong',
  description: "I've dealt with this kind of problem before and I still got things mixed up. These three stuck with me.",
  entries: [
    {
      label: 'A 504 is not a no',
      body: [
        'Billing returns a 504. I said the request failed and the transaction got cancelled, so just retry it.',
        "That's wrong. A 504 means you don't know what happened. The customer could already be charged, and if you retry without an idempotency key, they could get charged again.",
      ],
    },
    {
      label: 'Save before you act',
      body: [
        'I got asked what happens if the server crashes right after calling billing. I said to store the request immediately and mark it as processed. Storing it first was right, the status was not.',
        'If it already says processed, the restart skips it. It has to be saved as pending before the call, and only marked processed once billing confirms.',
      ],
    },
    {
      label: 'Waiting longer is not safer',
      body: [
        'I wanted to space the retries out, an hour, then six, then a day. But a provider may only remember a key for around 24 hours, so a retry on day two can look like a new charge.',
        "Waiting longer doesn't make a retry safe, the key does. For anything older than the key, the worker in this demo's code asks billing if the payment already went through before sending it again.",
      ],
    },
  ],
};
