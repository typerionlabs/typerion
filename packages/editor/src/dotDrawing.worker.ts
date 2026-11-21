import * as v from 'valibot';

import {computeDotProblem, dotReplySchema} from '#/dotProtocol.ts';
import type {DotReply} from '#/dotProtocol.ts';
import {renderDot} from '#/dotRender.ts';

/*
 * Constants.
 */

const scope = globalThis as unknown as {
  addEventListener(type: 'message', receive: (event: MessageEvent<unknown>) => void): void;
  postMessage(reply: DotReply): void;
  close(): void;
};

/*
 * Script.
 */

scope.addEventListener('message', event => {
  void renderDot(event.data).then(reply => {
    const parsed = v.safeParse(dotReplySchema, reply);
    scope.postMessage(
      parsed.success ? parsed.output : {type: 'problem', problem: computeDotProblem(parsed.issues, 'reply')}
    );
    scope.close();
  });
});
