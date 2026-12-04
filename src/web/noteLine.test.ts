import { expect, test } from "bun:test";
import { noteLine } from "./noteLine";

test("a title, a capture and anything else are told apart", () => {
  expect(noteLine("# Some Title")).toEqual({ kind: "title", mark: "# ", time: "", text: "Some Title" });
  expect(noteLine("- 09:41 an idea")).toEqual({ kind: "capture", mark: "- ", time: "09:41", text: " an idea" });
  expect(noteLine("just words")).toEqual({ kind: "text", mark: "", time: "", text: "just words" });
});

test("the parts of every line join back to exactly the line", () => {
  for (const line of ["# Some Title", "- 09:41 see [[Other]] now", "- 09:41", "-  no time", "- 9:41 short", "#no space", "", "plain"]) {
    const { mark, time, text } = noteLine(line);
    expect(mark + time + text).toBe(line);
  }
});
