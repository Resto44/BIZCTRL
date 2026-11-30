// Independent products may run concurrently. Repeated lines for the same
// product must retain invoice order because weighted stock cost and last price
// depend on earlier lines. Do not acknowledge posting until every group settles.
export async function processPurchaseProductGroups(lines, processLine, concurrency = 3) {
  const groups = new Map();
  for (const line of lines) {
    if (!line.product_id) continue;
    const key = String(line.product_id);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(line);
  }
  const pending = [...groups.values()];
  const batchSize = Math.max(1, Math.min(3, Number.isFinite(concurrency) ? Math.floor(concurrency) : 3));
  for (let start = 0; start < pending.length; start += batchSize) {
    const results = await Promise.allSettled(pending.slice(start, start + batchSize).map(async group => {
      for (const line of group) await processLine(line);
    }));
    const failed = results.find(result => result.status === 'rejected');
    if (failed) throw failed.reason;
  }
}
