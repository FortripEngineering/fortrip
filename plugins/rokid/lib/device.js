// What the glasses do for the app: hear, think, speak.
import { LanguageModel } from 'language-model';
import { promises } from './text.js';

let hearing = null;
/** Lets go of the microphone when the user leaves while it listens. */
export function hush() {
  hearing?.abort();
  hearing = null;
}

/** One spoken answer as text. */
export const listen = () => new Promise((resolve, reject) => {
  hush();
  const recognition = new SpeechRecognition();
  hearing = recognition;
  recognition.lang = 'zh-CN';
  recognition.onresult = ({ results, resultIndex }) => resolve(results[resultIndex][0].transcript);
  // After a result these change nothing: the promise is settled.
  recognition.onerror = () => reject({ code: 'no_speech' });
  recognition.onend = () => {
    if (hearing === recognition) hearing = null;
    reject({ code: 'no_speech' });
  };
  recognition.start();
});

const EVENTS_MS = 200;
const LATE_MS = 1_500;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// AIUI takes no `undefined` for the options.
async function create(options = {}) {
  if ((await LanguageModel.availability()) !== 'available') throw { code: 'no_model' };
  return LanguageModel.create(options);
}

async function prompt(session, text) {
  try {
    return await session.prompt(text);
  } catch (error) {
    console.error('[model]', error?.message ?? String(error));
    throw { code: 'no_model' };
  }
}

export const model = {
  /** A conversation that can call `tools`: { name, description, parameters }. */
  async start({ system, tools }) {
    const session = await create({
      initialPrompts: [{ role: 'system', content: system }],
      tools: tools.map((tool) => ({ type: 'function', function: tool })),
    });
    let calls = [];
    session.addEventListener('toolcall', ({ functionName, arguments: input }) => calls.push({ name: functionName, input: input ?? {} }));
    return {
      async prompt(text) {
        calls = [];
        const answer = await prompt(session, text);
        // The calls are told of just after the answer.
        await wait(EVENTS_MS);
        if (!calls.length && promises(answer ?? '')) await wait(LATE_MS);
        return { text: answer ?? '', calls };
      },
      destroy: () => session.destroy(),
    };
  },
  async once(text) {
    const session = await create();
    try {
      return await prompt(session, text);
    } finally {
      session.destroy();
    }
  },
};

export const say = (text) => speechSynthesis.speak(new SpeechSynthesisUtterance(text), 'immediate');
