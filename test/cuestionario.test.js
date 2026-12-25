const test = require("node:test");
const assert = require("node:assert");
const { parseQuiz } = require("../quiz-api");

const good = { q: "¿2+2?", options: ["1", "2", "3", "4"], answer: 3, why: "Suma." };

test("lee el JSON aunque venga con texto alrededor", () => {
    const out = parseQuiz("Aquí va:\n```json\n" + JSON.stringify({ questions: [good] }) + "\n```");
    assert.strictEqual(out.length, 1);
    assert.strictEqual(out[0].answer, 3);
});

test("descarta preguntas mal formadas", () => {
    const bad = [
        { ...good, answer: 4 },
        { ...good, options: ["1", "2"] },
        { ...good, options: ["1", "1", "2", "3"] },
        { ...good, q: "" }
    ];
    assert.deepStrictEqual(parseQuiz(JSON.stringify({ questions: bad })), []);
    assert.deepStrictEqual(parseQuiz("no es JSON"), []);
});
