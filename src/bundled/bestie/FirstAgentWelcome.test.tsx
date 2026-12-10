// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import {
  bestieKept,
  forgetFirstAgent,
  keepBestie,
  releaseBestie,
  rememberFirstAgent,
} from "./FirstAgentWelcome";

afterEach(() => localStorage.clear());

const scope = "community:viewer";
const agent = "b".repeat(64);
const dm = "11111111-1111-4111-8111-111111111111";

it("keeps the Bestie for the welcome in one DM only, until released", () => {
  expect(keepBestie(scope, agent, dm)).toBe(true);
  expect(bestieKept(scope, agent, dm)).toBe(true);
  expect(bestieKept(scope, agent, "another")).toBe(false);
  releaseBestie(scope, agent);
  expect(bestieKept(scope, agent, dm)).toBe(false);
});

it("ends with the agent's first-agent provenance, and with nothing else", () => {
  rememberFirstAgent(scope, agent);
  keepBestie(scope, agent, dm);
  keepBestie(scope, "c".repeat(64), dm);
  forgetFirstAgent(scope, agent);
  expect(bestieKept(scope, agent, dm)).toBe(false);
  expect(bestieKept(scope, "c".repeat(64), dm)).toBe(true);
});
