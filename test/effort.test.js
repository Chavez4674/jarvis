"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { modelParams, supportsEffort, defaultEffort } = require("../ai.js");

test("supportsEffort: solo modelos de razonamiento", () => {
    assert.equal(supportsEffort("openai/gpt-oss-120b"), true);
    assert.equal(supportsEffort("o3-mini"), true);
    assert.equal(supportsEffort("gpt-5"), true);
    assert.equal(supportsEffort("llama-3.3-70b"), false);
    assert.equal(supportsEffort(""), false);
    assert.equal(supportsEffort(undefined), false);
});

test("modelParams: el esfuerzo elegido manda sobre el .env", () => {
    const env = { AI_REASONING_EFFORT: "low" };
    assert.equal(modelParams("gpt-oss-120b", "jarvis", env, { effort: "high" }).reasoning_effort, "high");
    assert.equal(modelParams("gpt-oss-120b", "jarvis", env, { effort: "medium" }).reasoning_effort, "medium");
});

test("modelParams: sin esfuerzo (o inválido) usa el del servidor", () => {
    assert.equal(modelParams("gpt-oss-120b", "jarvis", {}, {}).reasoning_effort, "low");
    assert.equal(modelParams("gpt-oss-120b", "jarvis", { AI_REASONING_EFFORT: "high" }, {}).reasoning_effort, "high");
    assert.equal(modelParams("gpt-oss-120b", "jarvis", {}, { effort: "extremo" }).reasoning_effort, "low");
});

test("modelParams: no manda reasoning_effort a modelos que no razonan", () => {
    assert.equal("reasoning_effort" in modelParams("llama-3.3-70b", "jarvis", {}, { effort: "high" }), false);
});

test("defaultEffort", () => {
    assert.equal(defaultEffort({}), "low");
    assert.equal(defaultEffort({ AI_REASONING_EFFORT: "medium" }), "medium");
    assert.equal(defaultEffort({ AI_REASONING_EFFORT: "x" }), "low");
});
