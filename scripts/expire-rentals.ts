import { sweepExpiredRentals } from "../src/lib/rentals";
import { db } from "../src/lib/db";

async function main() {
  const result = await sweepExpiredRentals();
  console.log(`[expire-rentals] suspended=${result.suspended} deleted=${result.deleted} at ${new Date().toISOString()}`);
}

main()
  .catch((err) => {
    console.error("[expire-rentals] failed:", err);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
