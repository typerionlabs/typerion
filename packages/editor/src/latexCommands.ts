/*
 * The LaTeX commands a text cell's formulas complete after a `\`: the ones an article's math uses
 * most, each drawn by KaTeX. A test draws every entry, so the list never offers one that fails.
 */

/*
 * Types.
 */

// A command and what it gives. A template's `#{…}` fields are the arguments the author tabs through.
type LatexCommand = {
  readonly name: string;
  readonly detail: string;
  readonly template?: string;
};

/*
 * Constants.
 */

const GREEK: readonly LatexCommand[] = [
  ['alpha', 'α'],
  ['beta', 'β'],
  ['gamma', 'γ'],
  ['delta', 'δ'],
  ['epsilon', 'ϵ'],
  ['varepsilon', 'ε'],
  ['zeta', 'ζ'],
  ['eta', 'η'],
  ['theta', 'θ'],
  ['kappa', 'κ'],
  ['lambda', 'λ'],
  ['mu', 'μ'],
  ['nu', 'ν'],
  ['xi', 'ξ'],
  ['pi', 'π'],
  ['rho', 'ρ'],
  ['sigma', 'σ'],
  ['tau', 'τ'],
  ['phi', 'ϕ'],
  ['varphi', 'φ'],
  ['chi', 'χ'],
  ['psi', 'ψ'],
  ['omega', 'ω'],
  ['Gamma', 'Γ'],
  ['Delta', 'Δ'],
  ['Theta', 'Θ'],
  ['Lambda', 'Λ'],
  ['Pi', 'Π'],
  ['Sigma', 'Σ'],
  ['Phi', 'Φ'],
  ['Psi', 'Ψ'],
  ['Omega', 'Ω']
].map(([name, detail]) => ({name: name ?? '', detail: detail ?? ''}));

const SYMBOLS: readonly LatexCommand[] = [
  ['cdot', '⋅ product'],
  ['times', '× product'],
  ['div', '÷'],
  ['pm', '±'],
  ['mp', '∓'],
  ['approx', '≈'],
  ['sim', '∼'],
  ['simeq', '≃'],
  ['propto', '∝ proportional to'],
  ['equiv', '≡'],
  ['neq', '≠'],
  ['leq', '≤'],
  ['geq', '≥'],
  ['ll', '≪'],
  ['gg', '≫'],
  ['infty', '∞'],
  ['partial', '∂'],
  ['nabla', '∇'],
  ['ell', 'ℓ'],
  ['hbar', 'ℏ'],
  ['degree', '° degree'],
  ['circ', '∘'],
  ['prime', '′'],
  ['cdots', '⋯'],
  ['ldots', '…'],
  ['in', '∈'],
  ['notin', '∉'],
  ['subset', '⊂'],
  ['subseteq', '⊆'],
  ['cup', '∪'],
  ['cap', '∩'],
  ['emptyset', '∅'],
  ['forall', '∀'],
  ['exists', '∃'],
  ['to', '→'],
  ['rightarrow', '→'],
  ['leftarrow', '←'],
  ['Rightarrow', '⇒ implies'],
  ['Leftrightarrow', '⇔ if and only if'],
  ['mapsto', '↦'],
  ['langle', '⟨'],
  ['rangle', '⟩'],
  ['lfloor', '⌊'],
  ['rfloor', '⌋'],
  ['lceil', '⌈'],
  ['rceil', '⌉'],
  ['sum', '∑ sum'],
  ['prod', '∏ product'],
  ['int', '∫ integral'],
  ['oint', '∮ contour integral'],
  ['sin', 'sine'],
  ['cos', 'cosine'],
  ['tan', 'tangent'],
  ['arcsin', 'inverse sine'],
  ['arccos', 'inverse cosine'],
  ['arctan', 'inverse tangent'],
  ['log', 'logarithm'],
  ['ln', 'natural logarithm'],
  ['exp', 'exponential'],
  ['min', 'minimum'],
  ['max', 'maximum'],
  ['lim', 'limit'],
  [',', 'thin space'],
  [';', 'wide space'],
  ['quad', 'em space'],
  ['qquad', 'two em spaces']
].map(([name, detail]) => ({name: name ?? '', detail: detail ?? ''}));

const TEMPLATES: readonly LatexCommand[] = [
  {name: 'frac', detail: 'fraction', template: '\\frac{#{numerator}}{#{denominator}}'},
  {name: 'sqrt', detail: 'square root', template: '\\sqrt{#{x}}'},
  {name: 'sqrt[n]', detail: 'nth root', template: '\\sqrt[#{n}]{#{x}}'},
  {name: 'binom', detail: 'binomial', template: '\\binom{#{n}}{#{k}}'},
  {name: 'text', detail: 'upright words', template: '\\text{#{words}}'},
  {name: 'mathrm', detail: 'upright letters, for units', template: '\\mathrm{#{K}}'},
  {name: 'mathbf', detail: 'bold', template: '\\mathbf{#{x}}'},
  {name: 'mathit', detail: 'italic', template: '\\mathit{#{x}}'},
  {name: 'mathcal', detail: 'calligraphic', template: '\\mathcal{#{L}}'},
  {name: 'mathbb', detail: 'blackboard bold', template: '\\mathbb{#{R}}'},
  {name: 'operatorname', detail: 'a named function', template: '\\operatorname{#{name}}'},
  {name: 'hat', detail: 'x̂', template: '\\hat{#{x}}'},
  {name: 'bar', detail: 'x̄', template: '\\bar{#{x}}'},
  {name: 'vec', detail: 'vector arrow', template: '\\vec{#{v}}'},
  {name: 'dot', detail: 'ẋ time derivative', template: '\\dot{#{x}}'},
  {name: 'ddot', detail: 'ẍ second derivative', template: '\\ddot{#{x}}'},
  {name: 'tilde', detail: 'x̃', template: '\\tilde{#{x}}'},
  {name: 'overline', detail: 'line over', template: '\\overline{#{x}}'},
  {name: 'left(', detail: 'brackets that fit', template: '\\left( #{x} \\right)'},
  {name: 'left[', detail: 'square brackets that fit', template: '\\left[ #{x} \\right]'},
  {name: 'sum_', detail: 'sum with limits', template: '\\sum_{#{i=1}}^{#{n}}'},
  {name: 'int_', detail: 'integral with limits', template: '\\int_{#{a}}^{#{b}}'},
  {name: 'lim_', detail: 'limit as x tends to', template: '\\lim_{#{x \\to 0}}'},
  {
    name: 'begin{aligned}',
    detail: 'lines aligned at &',
    template: '\\begin{aligned}\n#{a} &= #{b} \\\\\n\\end{aligned}'
  },
  {
    name: 'begin{cases}',
    detail: 'cases',
    template: '\\begin{cases}\n#{a} & #{x > 0} \\\\\n#{b} & #{x \\le 0}\n\\end{cases}'
  },
  {
    name: 'begin{pmatrix}',
    detail: 'matrix in brackets',
    template: '\\begin{pmatrix}\n#{a} & #{b} \\\\\n#{c} & #{d}\n\\end{pmatrix}'
  }
];

export const LATEX_COMMANDS = [...TEMPLATES, ...GREEK, ...SYMBOLS];
