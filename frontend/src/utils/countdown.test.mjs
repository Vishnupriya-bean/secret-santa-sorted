import test from "node:test";
import assert from "node:assert/strict";

import { getExchangeCountdown } from "./countdown.js";

test("getExchangeCountdown computes multi-day and sub-day countdown accurately", () => {
  const target = "2026-12-25T18:00:00Z";
  const targetMs = new Date(target).getTime();

  const threeDaysBefore = targetMs - (3 * 86_400_000 + 4 * 3_600_000 + 5 * 60_000 + 9 * 1000);
  const multi = getExchangeCountdown(target, threeDaysBefore, "DRAWN");
  assert.equal(multi.days, 3);
  assert.equal(multi.hours, 4);
  assert.equal(multi.minutes, 5);
  assert.equal(multi.seconds, 9);
  assert.equal(multi.liveLabel, "3d 04h 05m 09s");
  assert.equal(multi.shortBadge, "3 days left");
  assert.equal(multi.prettyBadge, "3 days · 4h 5m left");

  const twoHoursBefore = targetMs - (2 * 3_600_000 + 15 * 60_000);
  const subDay = getExchangeCountdown(target, twoHoursBefore, "DRAWN");
  assert.equal(subDay.days, 0);
  assert.equal(subDay.liveLabel, "02h 15m 00s");
  assert.equal(subDay.shortBadge, "2h left");
  assert.equal(subDay.prettyBadge, "2h 15m 0s left");
});

test("getExchangeCountdown handles exchange day, concluded events, and COMPLETED status", () => {
  const target = "2026-12-25T18:00:00Z";
  const targetMs = new Date(target).getTime();

  const sameDay = getExchangeCountdown(target, targetMs + 2 * 3_600_000, "DRAWN");
  assert.equal(sameDay.isToday, true);
  assert.equal(sameDay.shortBadge, "Today!");
  assert.equal(sameDay.prettyBadge, "Gift day today!");

  const twoDaysLater = getExchangeCountdown(target, targetMs + 2 * 86_400_000, "DRAWN");
  assert.equal(twoDaysLater.passed, true);
  assert.equal(twoDaysLater.shortBadge, "Event Ended");
  assert.equal(twoDaysLater.prettyBadge, "Exchange ended");

  const completed = getExchangeCountdown(target, targetMs - 86_400_000, "COMPLETED");
  assert.equal(completed.completed, true);
  assert.equal(completed.liveLabel, "Exchange Completed");
  assert.equal(completed.prettyBadge, "Exchange complete");
});
