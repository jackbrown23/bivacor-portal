import { test, expect } from "bun:test";
import { safeUrl, loom, validFile } from "./types";

test("only HTTPS links without credentials or alternate ports", () => {
  for (const value of [
    "javascript:alert(1)",
    "data:text/plain,ok",
    "http://example.org",
    "//example.org",
    "https://user@example.org",
    "https://example.org:8080",
    "https://exa mple.org",
    "https://example.org\\foo",
  ]) {
    expect(safeUrl(value)).toBeUndefined();
  }
  expect(safeUrl("https://example.org/a?b=c")).toBe(
    "https://example.org/a?b=c",
  );
});
test("embed only exact Loom hosts and clips, strip tracking parameters", () => {
  const id = "a9".repeat(16);
  for (const host of ["loom.com", "www.loom.com"]) {
    expect(loom("https://" + host + "/share/" + id + "?sid=123")).toBe(
      "https://www.loom.com/embed/" + id,
    );
    for (const suffix of [".invalid", "@example.org", ":9999", ".loom.com"]) {
      expect(loom("https://" + host + suffix + "/share/" + id)).toBeUndefined();
    }
  }
  expect(loom("https://loom.com/share/" + id + "/evil")).toBeUndefined();
});
test("file selection requires non-empty supported extensions", () => {
  expect(validFile(new File(["x"], "doc.PDF"))).toBeTrue();
  expect(validFile(new File([], "empty.pdf"))).toBeFalse();
  expect(validFile(new File(["x"], "test.pdf.html"))).toBeFalse();
});
