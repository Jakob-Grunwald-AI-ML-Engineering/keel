import { type Contract, defineContract } from "@keel-kit/contract-kit";
import type { IdSource } from "../ids.ts";
import type { Random } from "../random.ts";

export const randomContract: Contract<Random> = defineContract<Random>("random", [
  {
    name: "returns exactly the bytes asked for",
    run(random, ctx) {
      const bytes = random.bytes(17);
      ctx.equal(bytes instanceof Uint8Array, true, "a Uint8Array");
      ctx.equal(bytes.length, 17, "length");
      ctx.equal(random.bytes(0).length, 0, "zero bytes");
    },
  },
  {
    name: "fills a request larger than one platform call",
    run(random, ctx) {
      const bytes = random.bytes(100_000);
      ctx.equal(bytes.length, 100_000, "length");
      ctx.equal(
        bytes.subarray(70_000).some((b) => b !== 0),
        true,
        "the tail is filled",
      );
    },
  },
  {
    name: "successive calls give different bytes",
    run(random, ctx) {
      ctx.equal(random.bytes(16).join() === random.bytes(16).join(), false, "two draws");
    },
  },
]);

export const idsContract: Contract<IdSource> = defineContract<IdSource>("ids", [
  {
    name: "ids are non-empty strings",
    run(ids, ctx) {
      const id = ids.next();
      ctx.equal(typeof id, "string", "type");
      ctx.equal(id.length > 0, true, "non-empty");
    },
  },
  {
    name: "ids do not repeat",
    run(ids, ctx) {
      const seen = new Set<string>();
      for (let i = 0; i < 1000; i++) seen.add(ids.next());
      ctx.equal(seen.size, 1000, "distinct ids");
    },
  },
]);
