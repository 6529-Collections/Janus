"use strict";
const fs = require("node:fs");
const { createHash } = require("node:crypto");
const { once } = require("node:events");
const { isDeepStrictEqual: equal } = require("node:util");
class Rejection extends Error {}
const fail = (code) => {
  throw new Rejection(code);
};
const ensure = (v, code = "E_SCHEMA") => {
  if (!v) fail(code);
};
const obj = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v) => typeof v === "string";
const has = (v, k) => Object.hasOwn(v, k);
function keys(v, required, optional = "", error = "E_SCHEMA") {
  const req = required ? required.split(" ") : [],
    allowed = new Set([...req, ...optional.split(" ").filter(Boolean)]);
  ensure(
    obj(v) &&
      req.every((k) => has(v, k)) &&
      Object.keys(v).every((k) => allowed.has(k)),
    error,
  );
}
const sha = (data) => createHash("sha256").update(data).digest("hex");
const canon = (o) =>
  Array.isArray(o)
    ? "[" + o.map(canon).join(",") + "]"
    : obj(o)
      ? "{" +
        Object.keys(o)
          .sort()
          .map((k) => JSON.stringify(k) + ":" + canon(o[k]))
          .join(",") +
        "}"
      : JSON.stringify(o);
function decode(bytes, maxDepth = Infinity) {
  const bad = () => fail("E_JSON");
  let s;
  try {
    s = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
      bytes,
    );
  } catch {
    bad();
  }
  const stack = [],
    space = /[ \t\n\r]*/y,
    num = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
  let i = 0,
    value;
  function skip() {
    space.lastIndex = i;
    space.exec(s);
    i = space.lastIndex;
  }
  function string() {
    const start = i++;
    if (s[start] !== '"') bad();
    while (i < s.length) {
      if (s[i] === "\\") {
        i += 2;
        continue;
      }
      if (s[i++] === '"') {
        let v;
        try {
          v = JSON.parse(s.slice(start, i));
        } catch {
          bad();
        }
        if (!v.isWellFormed()) bad();
        return v;
      }
    }
    bad();
  }
  for (;;) {
    skip();
    const frame = stack.at(-1);
    let key;
    if (frame) {
      const { map, arr } = frame;
      if (s[i] === (arr ? "]" : "}")) {
        stack.pop();
        i++;
        continue;
      }
      if (!frame.first) {
        if (s[i++] !== ",") bad();
        skip();
      }
      frame.first = false;
      if (!arr) {
        key = string();
        if (has(map, key)) bad();
        skip();
        if (s[i++] !== ":") bad();
        skip();
      }
    } else if (value !== undefined) {
      if (i !== s.length) bad();
      return value;
    }
    let v;
    if (s[i] === "[" || s[i] === "{") {
      if (stack.length >= maxDepth) bad();
      const arr = s[i++] === "[";
      v = arr ? [] : {};
      stack.push({ arr, map: v, first: true });
    } else if (s[i] === '"') v = string();
    else if (s.startsWith("true", i)) {
      i += 4;
      v = true;
    } else if (s.startsWith("false", i)) {
      i += 5;
      v = false;
    } else if (s.startsWith("null", i)) {
      i += 4;
      v = null;
    } else {
      num.lastIndex = i;
      if (!num.exec(s)) bad();
      i = num.lastIndex;
      v = NaN; // valid number, always out of domain for either interface
    }
    if (!frame) value = v;
    else if (frame.arr) frame.map.push(v);
    else
      Object.defineProperty(frame.map, key, {
        value: v,
        writable: true,
        enumerable: true,
        configurable: true,
      });
  }
}
function read(file) {
  try {
    if (!fs.statSync(file).isFile()) fail("E_IO");
    return fs.readFileSync(file);
  } catch {
    fail("E_IO");
  }
}
async function batch(handler) {
  const fragments = [];
  async function emit() {
    const result = handler(Buffer.concat(fragments));
    fragments.length = 0;
    if (!process.stdout.write(JSON.stringify(result) + "\n"))
      await once(process.stdout, "drain");
  }
  for await (const bytes of process.stdin) {
    let offset = 0,
      lf;
    while ((lf = bytes.indexOf(10, offset)) >= 0) {
      fragments.push(bytes.subarray(offset, lf));
      await emit();
      offset = lf + 1;
    }
    if (offset < bytes.length) fragments.push(bytes.subarray(offset));
  }
  if (fragments.length) await emit();
}
module.exports = {
  Rejection,
  fail,
  ensure,
  obj,
  str,
  keys,
  sha,
  canon,
  has,
  equal,
  decode,
  read,
  batch,
};
