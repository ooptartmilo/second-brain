import { expect, test } from "bun:test";
import { splitLinks } from "./links";

test("text without links is one plain segment", () => {
  expect(splitLinks("- 09:05 just a thought\n")).toEqual([{ text: "- 09:05 just a thought\n" }]);
  expect(splitLinks("")).toEqual([]);
});

test("links among text become link segments, in order", () => {
  expect(splitLinks("see [[A]] and [[B c]].")).toEqual([
    { text: "see " },
    { link: "A" },
    { text: " and " },
    { link: "B c" },
    { text: "." },
  ]);
});

test("a link at the start and at the end", () => {
  expect(splitLinks("[[A]] then [[B]]")).toEqual([{ link: "A" }, { text: " then " }, { link: "B" }]);
});

test("a title is trimmed", () => {
  expect(splitLinks("[[  A ]]")).toEqual([{ link: "A" }]);
});

test("empty, unclosed, unopened and multi-line brackets stay plain text", () => {
  for (const text of ["x [[]] y", "x [[  ]] y", "[[open", "a]]", "[[a\nb]]", "[[a\r\nb]]"]) {
    expect(splitLinks(text)).toEqual([{ text }]);
  }
});
