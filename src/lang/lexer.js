// Error type shared by the C++ and Python toolchains: message plus source position and a kind
// ("Compile error", "Error", "SyntaxError", "NameError", …) shown in the code panel.

export class CodeError extends Error {
  constructor(message, line, col, kind = 'Syntax error') {
    super(message);
    this.line = line;
    this.col = col;
    this.kind = kind;
  }
}
