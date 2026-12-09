// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { releaseEndedAnimations } from "./releaseAnimation";

// jsdom has no Web Animations. This stands in for the browser's animation,
// with the play state the test gives it.
const animation = (target: Element, playState: AnimationPlayState) => {
  const stub = { playState, timeline: {}, effect: { target }, cancel() {} };
  Element.prototype.animate = () => stub as unknown as Animation;
  stop = releaseEndedAnimations();
  target.animate(null);
  return stub;
};
const check = () => vi.advanceTimersByTime(1_000);
let stop = () => {};

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  stop();
  vi.useRealTimers();
  document.body.replaceChildren();
  Reflect.deleteProperty(Element.prototype, "animate");
});

it("frees an ended animation once its element has stayed outside the document", () => {
  const element = document.body.appendChild(document.createElement("div"));
  const ended = animation(element, "finished");
  check();
  check();
  expect(ended.timeline).not.toBeNull();
  element.remove();
  check();
  expect(ended.timeline).not.toBeNull();
  check();
  expect(ended.timeline).toBeNull();
});

it("keeps the animation of an element that returns to the document", () => {
  const element = document.body.appendChild(document.createElement("div"));
  const ended = animation(element, "idle");
  element.remove();
  check();
  document.body.append(element);
  check();
  element.remove();
  check();
  expect(ended.timeline).not.toBeNull();
});

it("keeps an animation that still runs outside the document", () => {
  const running = animation(document.createElement("div"), "running");
  for (let checks = 0; checks < 4; checks++) check();
  expect(running.timeline).not.toBeNull();
});
