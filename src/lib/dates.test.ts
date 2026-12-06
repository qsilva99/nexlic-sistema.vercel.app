import test from "node:test";
import assert from "node:assert/strict";
import {
  NEXLIC_TIMEZONE,
  addBusinessDays,
  addLocalDays,
  diffLocalDays,
  formatLocalDateBR,
  formatLocalDateTimeBR,
  formatShortDateBR,
  parseLocalDate,
  parseLocalDateEndOfDay,
  todayLocalISO,
  toCompactYmd,
  toDatetimeLocalValue,
  toLocalISO,
} from "./dates.ts";

test("timezone padrão é America/Bahia", () => {
  assert.equal(NEXLIC_TIMEZONE, "America/Bahia");
});

test("toLocalISO e todayLocalISO respeitam fronteira de meia-noite UTC vs America/Bahia (UTC-3)", () => {
  // 01:30 UTC em 1º de março ainda é 22:30 do dia 28 de fevereiro na Bahia (UTC-3)
  const utcEarlyMorning = new Date("2026-03-01T01:30:00.000Z");
  assert.equal(toLocalISO(utcEarlyMorning), "2026-02-28");
  assert.equal(todayLocalISO(utcEarlyMorning), "2026-02-28");

  // 03:00 UTC em 1º de março já é 00:00 de 1º de março na Bahia
  const bahiaMidnightUtc = new Date("2026-03-01T03:00:00.000Z");
  assert.equal(toLocalISO(bahiaMidnightUtc), "2026-03-01");
  assert.equal(toCompactYmd(bahiaMidnightUtc), "20260301");
});

test("parseLocalDate faz round-trip exato sem recuar um dia e rejeita datas inválidas", () => {
  const d = parseLocalDate("2026-05-01");
  assert.ok(d instanceof Date);
  assert.equal(d.toISOString(), "2026-05-01T03:00:00.000Z");
  assert.equal(toLocalISO(d), "2026-05-01");
  assert.equal(formatLocalDateBR("2026-05-01"), "01/05/2026");
  assert.equal(formatShortDateBR("2026-05-01"), "01/05");

  const endOfDay = parseLocalDateEndOfDay("2026-05-01");
  assert.ok(endOfDay instanceof Date);
  assert.equal(toLocalISO(endOfDay), "2026-05-01");
  assert.equal(formatLocalDateTimeBR(endOfDay), "01/05/2026 23:59");

  // Rejeição de datas inexistentes no calendário
  assert.equal(parseLocalDate("2026-02-29"), null); // 2026 não é bissexto
  assert.equal(parseLocalDate("2026-02-31"), null);
  assert.equal(parseLocalDate("2024-02-29") !== null, true); // 2024 é bissexto
  assert.equal(parseLocalDate("01/05/2026"), null);
  assert.equal(parseLocalDate(""), null);
});

test("addLocalDays e diffLocalDays mantêm precisão exata no calendário local", () => {
  assert.equal(addLocalDays("2026-02-28", 1), "2026-03-01");
  assert.equal(addLocalDays("2026-03-01", -1), "2026-02-28");
  assert.equal(diffLocalDays("2026-03-10", "2026-03-01"), 9);
  assert.equal(diffLocalDays("2026-02-27", "2026-03-01"), -2);
});

test("addBusinessDays pula fins de semana, aceita dias negativos e respeita feriados", () => {
  // Sexta-feira 2026-05-08 + 1 dia útil = Segunda-feira 2026-05-11
  assert.equal(addBusinessDays("2026-05-08", 1), "2026-05-11");
  // Sexta-feira 2026-05-08 + 3 dias úteis = Quarta-feira 2026-05-13
  assert.equal(addBusinessDays("2026-05-08", 3), "2026-05-13");
  // Segunda-feira 2026-05-11 - 1 dia útil = Sexta-feira 2026-05-08
  assert.equal(addBusinessDays("2026-05-11", -1), "2026-05-08");
  // Com feriado na segunda-feira 2026-05-11 -> pula para terça-feira 2026-05-12
  assert.equal(addBusinessDays("2026-05-08", 1, ["2026-05-11"]), "2026-05-12");
  // Zero dias úteis mantém a mesma data
  assert.equal(addBusinessDays("2026-05-08", 0), "2026-05-08");
});

test("toDatetimeLocalValue formata no fuso America/Bahia", () => {
  const sample = new Date("2026-05-01T15:45:00.000Z");
  assert.equal(toDatetimeLocalValue(sample), "2026-05-01T12:45");
});
