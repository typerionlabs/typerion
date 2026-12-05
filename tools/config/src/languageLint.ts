/*
 * Types.
 */

export type SyntaxNode = {
  readonly type: string;
  readonly operator?: string;
  readonly name?: string;
  readonly value?: unknown;
  readonly computed?: boolean;
  readonly left?: SyntaxNode;
  readonly right?: SyntaxNode;
  readonly property?: SyntaxNode;
  readonly expression?: SyntaxNode;
  readonly parent?: SyntaxNode | null;
  readonly id?: SyntaxNode;
  readonly expressions?: readonly SyntaxNode[];
};

type RuleContext = {
  readonly filename: string;
  readonly report: (problem: {readonly node: SyntaxNode; readonly messageId: string}) => void;
};

/*
 * Constants.
 */

const OWN_LANGUAGE_FOLDER = /(?:^|\/)(?:typescript|python|pythonChecker|r|sql|lua|luaChecker)\//;
const TEST_SOURCE = /(?:\.(?:test|fixture)\.[cm]?[jt]sx?$|\/e2e\/|\/globalSetup\.[cm]?[jt]s$)/;
/** Rewriting this wire validator changes shared frame bytes and invalidates recorded first paint. */
const CAPTURED_WIRE_SCHEMA = /(?:^|\/)packages\/runtime\/src\/schemas\/capturedGraph\.ts$/;
const LANGUAGE_TABLES: ReadonlySet<string | undefined> = new Set([
  'LANGUAGES',
  'LANGUAGE_SYNTAX',
  'READ_ATTRIBUTES_BY_LANGUAGE',
  'LANE_LANGUAGES',
  'CAPTURED_LANGUAGES',
  'CHECKING_LANGUAGES',
  'EDITING_LANGUAGES',
  'PICTURE_LANGUAGES'
]);
const EQUALITY_OPERATORS = new Set(['===', '!==', '==', '!=']);
const EXPRESSION_WRAPPERS = new Set([
  'ChainExpression',
  'TSAsExpression',
  'TSSatisfiesExpression',
  'TSTypeAssertion',
  'TSNonNullExpression',
  'ParenthesizedExpression'
]);

/*
 * Config.
 */

export default {
  meta: {name: 'typerion'},
  rules: {
    'no-language-comparison': {
      meta: {
        type: 'problem',
        schema: [],
        messages: {
          languageComparison:
            'Use a language capability table, a cell-kind predicate or an exhaustive switch.'
        }
      },
      create(context: RuleContext) {
        return {
          BinaryExpression(node: SyntaxNode) {
            if (checkIsForbiddenLanguageComparison(node, context.filename)) {
              context.report({node, messageId: 'languageComparison'});
            }
          }
        };
      }
    }
  }
};

/*
 * Helpers.
 */

export function checkIsForbiddenLanguageComparison(node: SyntaxNode, filename: string): boolean {
  if (checkIsExemptSource(filename)) {
    return false;
  }
  if (!checkIsLanguageComparison(node)) {
    return false;
  }
  return !checkIsInsideLanguageTable(node);
}

function checkIsExemptSource(filename: string): boolean {
  const path = filename.replaceAll('\\', '/');
  return OWN_LANGUAGE_FOLDER.test(path) || TEST_SOURCE.test(path) || CAPTURED_WIRE_SCHEMA.test(path);
}

function checkIsLanguageComparison(node: SyntaxNode): boolean {
  if (!EQUALITY_OPERATORS.has(node.operator ?? '')) {
    return false;
  }
  const left = unwrapExpression(node.left);
  const right = unwrapExpression(node.right);
  return checkHasLanguageStringOperands(left, right) || checkHasLanguageStringOperands(right, left);
}

function checkHasLanguageStringOperands(
  left: SyntaxNode | undefined,
  right: SyntaxNode | undefined
): boolean {
  return checkIsLanguageProperty(left) && checkIsStringLiteral(right);
}

function checkIsInsideLanguageTable(node: SyntaxNode): boolean {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (parent.type === 'VariableDeclarator' && LANGUAGE_TABLES.has(parent.id?.name)) {
      return true;
    }
  }
  return false;
}

function unwrapExpression(node: SyntaxNode | undefined): SyntaxNode | undefined {
  return node !== undefined && EXPRESSION_WRAPPERS.has(node.type) ? unwrapExpression(node.expression) : node;
}

function checkIsLanguageProperty(node: SyntaxNode | undefined): boolean {
  return (
    node?.type === 'MemberExpression' &&
    (node.computed === true
      ? node.property?.type === 'Literal' && node.property.value === 'language'
      : node.property?.name === 'language')
  );
}

function checkIsStringLiteral(node: SyntaxNode | undefined): boolean {
  return (
    (node?.type === 'Literal' && typeof node.value === 'string') ||
    (node?.type === 'TemplateLiteral' && node.expressions?.length === 0)
  );
}
