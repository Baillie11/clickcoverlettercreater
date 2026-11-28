const { bad, text, normal, tokens } = require('../jobs/listing');

const questionKinds = ['selectionCriteria', 'screeningAnswers'];
const questionTitle = { selectionCriteria: 'Selection criteria', screeningAnswers: 'Screening answers' };

function cleanQuestions(value = []) {
  if (!Array.isArray(value) || value.length > 12) throw bad('Use up to 12 questions per document.');
  const prompts = value.map(item => text(item, 'Question', 360, true));
  if (prompts.some(prompt => /[\r\n]/.test(prompt))) throw bad('Use one line per question.');
  if (new Set(prompts.map(normal)).size !== prompts.length) throw bad('Remove duplicate questions.');
  return prompts;
}

function questionText(kind, questions, answers) {
  return questionTitle[kind] + '\n\n' + questions.map((question, index) =>
    (index + 1) + '. ' + question + '\n' + (answers[index] || '[Answer required]')
  ).join('\n\n');
}

function cleanAnswers(value, questions) {
  if (!Array.isArray(value) || value.length !== questions.length) throw bad('Supply one answer for each question.');
  return value.map(item => text(item, 'Answer', 800));
}

function buildQuestionDocument(kind, questions, evidence) {
  const index = evidence.filter(item => item.text.length <= 800).map(item => ({ item, words: tokens(item.text) }));
  const byQuestion = questions.map(question => {
    const words = tokens(question);
    return index.map(entry => ({
      item: entry.item, overlap: [...words].filter(word => entry.words.has(word)).length
    })).filter(entry => entry.overlap >= 2)
      .sort((a, b) => b.overlap - a.overlap)
      .slice(0, 2).map(entry => entry.item);
  });
  const answers = byQuestion.map(matches => kind === 'selectionCriteria' ? matches[0]?.text ?? '' : '');
  return { text: questionText(kind, questions, answers), evidence: [...new Map(byQuestion.flat().map(item => [item.id, item])).values()],
    questions, answers, suggestions: byQuestion };
}

function sameQuestions(left, right) {
  return Array.isArray(left) && left.length === right.length && left.every((value, index) => value === right[index]);
}

module.exports = { questionKinds, cleanQuestions, cleanAnswers, questionText, buildQuestionDocument, sameQuestions };
