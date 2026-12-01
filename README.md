# rvscope

A RISC-V simulator for learning and writing assembly, built from scratch in Rust and compiled to WebAssembly so it runs entirely in the browser.

**Try it live at [mrtz.app/rvscope](https://mrtz.app/rvscope/)** — nothing to install, and your programs never leave the browser.

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/screenshots/workbench-light.png">
  <img alt="The rvscope workbench: the factorial example paused at cycle 14 on the five-stage pipeline with forwarding, with the editor, the machine code of every line, the register file and the run statistics" src="docs/screenshots/workbench-dark.png">
</picture>

## What it is

rvscope is a tool for students and anyone learning computer architecture with RISC-V: write a program, assemble it and inspect exactly what each line turns into. It is designed around three ideas:

- **Everything runs on the client.** The core is a Rust library compiled to WebAssembly; the web app is static files with no backend.
- **One instruction table rules everything.** The encoder, decoder, assembler and the in-app instruction reference are all generated from the same table, so the reference can never describe an instruction the simulator does not support.
- **Deterministic and honest errors.** The same source always produces the same bytes, and a badly written program is a list of errors with line and column, never a crash.

Four ISAs can be picked, like the processor model: **RV32IM** (the base integer set plus multiply and divide, the default and what most architecture courses use), **RV32IMC** (adds the 16-bit compressed instructions of the C extension), and **RV64IM** and **RV64IMC**, with 64-bit registers and addresses. All four run on every processor model.

## What makes it interesting

- **A real two-pass assembler**, not a regex translator: tokenizer with source spans, operand and expression parser with C precedence (`label+4`, `(1 << 31) - 1`, `%hi(sym)`, `%lo(sym)(a0)`, `.equ` constants), numeric local labels (`1:` / `1b` / `1f`), several statements per line with `;`, sections, data directives with natural alignment, and pseudo-instruction expansion with the shortest correct sequence (`li` picks one or two instructions depending on the constant).
- **Conformance with the official [riscv-tests](https://github.com/riscv-software-src/riscv-tests)**: the 40 applicable rv32ui tests, the 8 rv32um tests and rv32uc on RV32, and the 52 applicable rv64ui tests, the 13 rv64um tests and rv64uc on RV64, are assembled by rvscope's own assembler and run in CI on every processor model that resolves data hazards, which must also retire exactly the same instructions with the same effects and end in exactly the same architectural state as the single-cycle reference. A separate equivalence suite holds every model to the same standard on everything the official tests never exercise: each kind of exception, faults hidden behind taken branches or after the exit call (which must never fire), faults in either lane of the dual-issue core, and programs that read console input. They are preprocessed once from the upstream sources with a small replacement for the test environment, so neither CI nor contributors need a RISC-V toolchain.
- **Five processor models sharing one semantics**: a single-cycle reference, a classic five-stage pipeline (IF, ID, EX, MEM, WB) in three flavours that differ only in their hazard unit, and an in-order dual-issue superscalar. Without hazard detection, a dependent instruction visibly reads the stale value; with hazard detection, the decode stage holds it back and inserts bubbles until the producer writes back, so the program gives the same result as on the single-cycle model at the cost of extra cycles; with forwarding, EX takes its operands straight from the EX/MEM and MEM/WB latches (newest producer first, store data included) and the only bubble left is the one after a load whose value is needed by the very next instruction. Every model publishes the same per-cycle snapshot: for each stage and lane, the instruction it holds (or a bubble), whether it moved on, was held back or was flushed, the control signals, and the values on the wires (operands and the latch each one was forwarded from, ALU result, next PC, data address, memory access and register write). The single-cycle model shows it as one stage. Alongside it, the statistics count cycles, retired instructions, CPI, hazard bubbles, flushed instructions and dual-issue cycles. The dual-issue model runs two forwarding lanes side by side over a sliding two-instruction fetch window: the older instruction always issues unless it hits a load-use bubble, and the younger joins it only when it does not read the older one's result, the pair needs at most one data-memory access, and the older one is not a branch or jump (a control transfer closes its pair). System calls and faulting instructions go alone, write-back retires lane 0 before lane 1, so a fault in either lane stays precise. Branches resolve in EX and flush the two younger instructions, traps are precise (detected in their stage, taken at write-back, nothing younger touches memory), and all models call the same ALU, branch and memory-access functions, so they cannot disagree on what an instruction does, only on when.
- **Bit-exact encoding and decoding** for every instruction format (R, I, S, B, U, J) and the nine compressed formats (CR, CI, CSS, CIW, CL, CS, CA, CB, CJ), checked with encode → decode → disassemble → re-assemble round trips over every instruction in both tables and both bases (the same 16 bits can mean `c.jal` on RV32 and `c.addiw` on RV64).
- **The C extension as the hardware sees it**: a compressed instruction is decoded into the 32-bit instruction it stands for plus a length of 2 bytes, so every model runs the same expansion and only the next PC changes (`pc + 2`). Fetch reads 2 or 4 bytes, a 32-bit instruction may start at any even address (even straddling a memory page), the pipelines' fetch adder adds 2 or 4, and the dual-issue model pairs instructions of different lengths. The listing, the disassembly and the datapath show both the compressed form you wrote and its expansion. The assembler never compresses on its own: what you write is what you get, so turning C on never moves an address. HINT and reserved encodings stop with a clear error instead of running as `nop`, since in a teaching tool `c.addi x0, 5` is almost always a mistake.
- **RV64 without losing a bit**: registers, the PC and addresses are 64 bits wide in the core on both bases (on RV32 every result is cut back to 32 bits, so nothing changes there), with the `*w` instructions, `ld`/`sd`/`lwu`, 6-bit shift amounts, the RV64 compressed instructions, `li` for any 64-bit constant in at most eight instructions, and system calls that print and read 64-bit integers. JavaScript numbers hold only 53 bits exactly, so every machine value crosses into the web app as a `BigInt` and is never rounded. The memory map stays the same on both bases: peripherals sit at `0xffffffffffff0000`, the sign extension of their RV32 address, so `lui t0, 0xffff0` still reaches them and the same programs work unchanged.
- **Error reporting built for an editor**: every error carries line, column and length, all errors in a file are reported at once, and a fuzz-style test throws thousands of garbage lines at the assembler to prove it never panics.
- **Exact step back on every model**: the simulation session keeps a copy of the machine every N cycles and steps back by replaying deterministically from the nearest copy, instead of keeping an undo log per instruction. Copies are thinned out (every other one dropped, interval doubled) as a run grows, so memory stays bounded and stepping back never replays more than one interval. Console input is recorded with the cycle it arrived at, so rewinding past a read puts the text back in the input queue and running forward again reproduces the same output. Tests rewind every model cycle by cycle through a whole program and compare each state with a fresh run, including runs of tens of thousands of cycles.
- **An editor that speaks the assembler's language**: the CodeMirror 6 editor highlights mnemonics, pseudo-instructions, directives, registers, labels and `%hi`/`%lo` from a vocabulary the wasm core exports (generated from the same tables the assembler uses, so it cannot drift), reassembles as you type, underlines each error at its exact column (character columns are converted to UTF-16 offsets, so accented comments do not shift the marks), and shows the address, machine code and real instructions of every source line in a column aligned with it, pseudo-instruction expansions included.
- **A debugger that never freezes the page**: step, step back, run and pause at ten speeds from one cycle per second to as fast as the browser allows. Continuous runs are sliced into one chunk per animation frame; at full speed the chunk size adapts to keep each frame under ~12 ms. Breakpoints live in a gutter (click or <kbd>F9</kbd>), follow their line while you edit and are translated to addresses through the assembler listing; the line about to execute is marked both in the source and in the disassembly column. When a program asks for console input, the run pauses, focuses the input box and resumes on its own once you answer.
- **Registers and memory you can actually read**: registers switch between hexadecimal, signed and unsigned decimal and ASCII, with the ones written in the last step highlighted (16 digits in a single column on RV64). The memory panel pages through the text, data, stack and I/O segments in words or bytes (and double words on RV64, with addresses labelled as the program sees them) with an ASCII column, follows `sp` while the stack grows, jumps to an address, a label or a register expression (`0x10000000`, `n`, `sp + 8`), and marks the bytes the last cycle loaded or stored. Every byte on screen is read from the core on demand, one 256-byte page at a time.
- **A datapath and a pipeline chart you can follow cycle by cycle**: every model has its own SVG datapath in which only the wires the current instruction uses light up, labelled with their values, and every multiplexer shows the input it picks; the pipelined models draw one column per stage between the four pipeline latches, with the forwarding multiplexers when the model has them and the two lanes stacked on the dual-issue model. Next to it, a stage-by-cycle chart of the last 32 cycles gives every dynamic instruction its own row (each loop iteration is a new one) and marks held-back and flushed instructions and every operand forwarded into EX with the latch, and on the dual-issue model the lane, it came from. The core rebuilds the chart from the per-cycle snapshots: since every model is in order, reading the stages from write-back to fetch always lists the instructions in flight from oldest to youngest, so instructions can be followed without tagging them, and a test checks that this holds on every model over all 48 riscv-tests.
- **A cache that measures without lying**: an instruction cache and a data cache, each switched on separately, with configurable sets, ways and line size, LRU, FIFO or random replacement (seeded, so runs stay deterministic) and, for data, write-back or write-through with or without write-allocate. The cache only counts: it is fed from the instructions each model retires, so it never changes cycles or results and every model reports the same hits and misses for the same program. The panel splits the last address into tag, index and offset, marks the line that hit or missed in the set-by-way table (with valid and dirty bits and which line goes next), counts accesses, hits, evictions and dirty write-backs, and charts the cumulative hit rate. Stepping back rewinds the cache too.
- **Memory-mapped peripherals**: 16 LEDs, 16 switches and a 32 × 32 pixel display live at fixed addresses as plain memory, so a program drives them with ordinary loads and stores (`0x00RRGGBB` per pixel). The switches are read-only for the program and can be flipped while it runs; the move is recorded like console input, so stepping back and forward replays it exactly.
- **The instruction reference, always one key away**: <kbd>F2</kbd> opens a side panel (non-modal, so you keep typing with it open) with every supported instruction grouped by kind, plus pseudo-instructions with their expansions, directives, system calls and the register file with its calling convention. Each instruction unfolds into a card with its syntax, what it does, its operation, a worked example with the encoded word and its 32 bits (16 for compressed instructions) split into fields, fixed bits shaded. Compressed instructions also show their expansion and their register and immediate restrictions, and every entry says whether it exists only on RV32 or only on RV64; the shifts, whose encoding differs, show both. A search box matches mnemonics, descriptions and operations in any order and without accents; hovering an instruction in the editor, or moving the cursor onto it, shows its card in place, and <kbd>F2</kbd> there jumps to it. Since it comes from the same table as the assembler, it can never list something rvscope does not accept. It also prints, for the courses where the reference sheet still has to be on paper: the first A4 page holds RV32IM and C, and a second page is an RV64 annex with only what changes.
- **Examples, saved programs and shareable links**: the examples dialog loads ready-made programs (loops, a recursive factorial, console input, data hazards, cache-friendly and cache-hostile traversals, peripherals, compressed instructions and a 64-bit Fibonacci table), each one saying what to look at; the last two switch to the ISA they need. The chosen ISA is remembered and travels in the share link. Your own programs are saved by name in the browser, the draft survives a reload, and a share link carries the whole program compressed inside the URL fragment, which never reaches any server. Loading something over unsaved changes always asks first, and is a single undo step.
- **A strict boundary between core and UI**: only one crate knows about `wasm-bindgen`, and it is a thin translation layer over a plain-Rust session (assemble, pick a model, step, step back, run with a cycle budget and breakpoints, feed console input, read memory by ranges, take a snapshot of registers, statistics and every pipeline stage with its disassembly and source line). Everything is tested natively and usable from the command line; the web app never reimplements processor logic.

## A closer look

The datapath follows every cycle, with the wires in use lit up and labelled with their values; on the pipelined models it draws one column per stage between the pipeline latches (here, the five-stage pipeline with forwarding, in both themes):

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/screenshots/datapath-light.png">
  <img alt="Five-stage datapath: each stage shows the instruction it holds, the active wires are highlighted with their values, and the register write of the last cycle is marked in the accent colour" src="docs/screenshots/datapath-dark.png">
</picture>

The pipeline chart gives each dynamic instruction its own row. On the dual-issue model below, the subscript is the lane, dimmed cells are instructions held back in decode, and the arrows under EX name the latch each operand was forwarded from:

![Pipeline chart of the data-hazard example on the dual-issue model, eight cycles in, with held-back decode stages and forwarded operands](docs/screenshots/pipeline-dark.png)

The cache panel after running the cache example, which fills and sums a 16 × 16 matrix row by row: the data cache settles at 75 % (one miss per 16-byte line) and the instruction cache at 99.7 %:

![Cache panel with both caches enabled: settings, address split into tag, index and offset, counters, cumulative hit-rate chart and the set-by-way table](docs/screenshots/cache-dark.png)

With the C extension, 2-byte and 4-byte instructions mix freely: in the compressed example the addresses in the machine-code column advance by 2 or by 4, and each compressed word is shown with the instruction it expands to:

![The compressed example on RV32IMC in the light theme, paused inside its loop: the machine-code column shows 16-bit words such as 45a1 next to 32-bit ones, at addresses two bytes apart](docs/screenshots/compressed-light.png)

On RV64IM the 64-bit example fills a table with Fibonacci numbers up to fib(90) using `ld` and `sd`. The registers show all 16 hexadecimal digits, and the console prints fib(90) exactly, then the same sum done with `addw` (only the low 32 bits, sign-extended) and the low word read back with `lwu`:

![The 64-bit example finished on RV64IM in the dark theme: the whole program with its machine code, registers in a single column with 16 digits, and the console showing 2880067194370816120](docs/screenshots/rv64-dark.png)

The peripherals example copies the switches to the LEDs and draws one bar per raised switch:

![Peripherals panel in the light theme: eight switches raised, the same LEDs lit and the matching bars drawn on the 32 × 32 display](docs/screenshots/devices-light.png)

The instruction reference opens beside the editor, and the programs dialog keeps named programs and the share link:

![The instruction reference panel open next to the editor, with its search box, section index and the first arithmetic and logic instructions](docs/screenshots/cheatsheet-dark.png)

![Programs dialog in the light theme with two saved programs, the save field and the share link](docs/screenshots/programs-light.png)

## How it works

1. **`rv-isa`** holds the instruction table: mnemonic, format, opcode/funct fields, operand shape, the base it belongs to, a one-line description and a pseudocode summary for each of the 65 instructions (the 48 of RV32IM and the 17 that only RV64 has), plus a second table with the 34 compressed instructions (fixed bits, 3-bit register fields, how the immediate bits are scattered, restrictions and the instruction each one expands to), the pseudo-instruction list and the register file with its ABI calling convention.
2. **`rv-asm`** reads the source line by line. The first pass places every statement in `.text` or `.data` and binds labels (a label on its own line attaches to the next item, after alignment). The second pass evaluates operands, expands pseudo-instructions, encodes them through `rv-isa` and builds a listing that maps every address back to its source line.
3. **`rv-core`** loads the program into a segmented memory map (with the peripherals mapped into the I/O segment) and runs it on the chosen processor model; every model implements the same `Processor` trait (step one clock cycle, run, inspect state) and reports what each retired instruction changed, which is also what feeds the caches.
4. **`rv-cli`** exposes the assembler and the simulator from a terminal; **`rv-wasm`** wraps the core in a `Simulator` for the web app, which receives plain JavaScript objects (typed by hand in `web/src/core.ts`) and only draws them.

## Architecture

```text
rvscope/
├── Cargo.toml            Cargo workspace (edition 2024)
├── crates/
│   ├── rv-isa/           instruction table, registers, formats, encoder, decoder, disassembler
│   ├── rv-asm/           lexer, parser, expression evaluator, pseudo-instruction expansion, two-pass assembler
│   ├── rv-core/          processor models, memory, peripherals, caches and system calls
│   ├── rv-wasm/          wasm-bindgen facade used by the web app
│   └── rv-cli/           `rvscope` command-line tool
├── web/                  Vite + strict TypeScript app that loads the wasm core
├── examples/             sample assembly programs (also bundled into the web app)
└── docs/
    ├── decisions/        architecture decision records
    └── screenshots/      README images, regenerated with `npm run screenshots`
```

## Requirements

- Rust stable (1.85 or newer) with the `wasm32-unknown-unknown` target
- [`wasm-pack`](https://github.com/rustwasm/wasm-pack) 0.13 or newer
- Node.js 22.12 or newer

```bash
rustup target add wasm32-unknown-unknown
```

## Usage

### Command line

Assemble a file and print the listing (address, machine word, decoded instruction, source line):

```bash
cargo run -p rv-cli -- asm examples/factorial.s
```

```text
00000000  10000517  auipc a0, 0x10000               7: lw    a0, n
00000004  00052503  lw a0, 0(a0)                    7: lw    a0, n
00000008  00000097  auipc ra, 0x0                   8: call  factorial
0000000c  010080e7  jalr ra, 16(ra)                 8: call  factorial
00000010  00a00893  addi a7, zero, 10               9: li    a7, 10            # salir
...
00000028  00a2de63  bge t0, a0, 0x44               18: ble   a0, t0, base
```

Errors are reported in the usual `file:line:column` form, all at once:

```text
bad.s:1:14: addi: el inmediato 9000 está fuera de rango (-2048 a 2047)
bad.s:2:1: instrucción desconocida «bogus»
```

Run a program (on the single-cycle processor unless told otherwise). What the program prints goes to stdout, what it reads (system calls 5, 8 and 12) comes from stdin, and the stop reason, the source line it happened on and the register file go to stderr, so redirecting stdout keeps only the program's own output:

```bash
cargo run -p rv-cli -- run examples/factorial.s
```

```text
parada en la línea 10: 0x00000014: el programa terminó con código 0
ciclos: 85  instrucciones: 85  pc: 0x00000018
zero 0x00000000     ra 0x00000010     sp 0x7ffffff0     gp 0x00000000
  tp 0x00000000     t0 0x00000001     t1 0x00000006     t2 0x00000000
  s0 0x00000000     s1 0x00000000     a0 0x000002d0     a1 0x00000000
...
```

`--isa` picks the ISA on both `asm` and `run`: `rv32im` (default), `rv32imc`, `rv64im` or `rv64imc`. On RV64 the trace, the summary and the registers are printed with 16 digits:

```bash
cargo run -p rv-cli -- run --isa rv64im examples/rv64.s
```

```text
2880067194370816120
0x27f80ddaa1ba7878
-1581614984
2713352312
parada en la línea 43: 0x00000074: el programa terminó con código 0
ciclos: 658  instrucciones: 658  pc: 0x0000000000000078
...
```

The final report includes the CPI and, on the pipelined models, the bubbles and flushed instructions behind the extra cycles (plus the cycles that issued two instructions on `2-vias`). `--trace` adds one line per retired instruction (cycle, address, word, source line, disassembly and what it changed), `--numeric` names registers `x0`–`x31`, and `--max-cycles <n>` caps the run (10 000 000 by default) so an infinite loop ends with a message instead of hanging. `--cpu <model>` picks the processor: `un-ciclo` (default), `2-vias`, the dual-issue model (112 cycles for the factorial example, with the same 85 instructions retired), `5-etapas-forwarding`, the five-stage pipeline with forwarding (the factorial example above takes 130 cycles there instead of 85; the rest is load-use bubbles, branch flushes and serialised system calls), `5-etapas-burbujas`, the same pipeline stalling on every data hazard instead (179 cycles), or `5-etapas-sin-riesgos`, the same pipeline without forwarding or hazard detection, where an instruction only sees a register written three or more instructions earlier:

```bash
cargo run -p rv-cli -- run --trace --cpu 5-etapas-sin-riesgos hazard.s
```

```text
       5  00000000  00500513  L1     addi a0, zero, 5             a0 = 0x00000005
       6  00000004  00150593  L2     addi a1, a0, 1               a1 = 0x00000001
       7  00000008  00000013  L3     addi zero, zero, 0
       8  0000000c  00000013  L4     addi zero, zero, 0
       9  00000010  00150613  L5     addi a2, a0, 1               a2 = 0x00000006
```

The process exit code is the one the program passed to its exit system call; a fault or an unfinished run exits with 1.

List every instruction and pseudo-instruction of an ISA, grouped (RV32IM unless `--isa` says otherwise; with C, the compressed instructions are listed too):

```bash
cargo run -p rv-cli -- isa --isa rv64imc
```

The user-facing text (messages, descriptions) is in Spanish, the language of the course the tool was born for.

### Web app

```bash
cd web
npm install
npm run wasm     # builds crates/rv-wasm into web/src/wasm/pkg
npm run dev
```

Shortcuts: <kbd>F10</kbd> step, <kbd>Shift</kbd>+<kbd>F10</kbd> step back, <kbd>Ctrl</kbd>+<kbd>Enter</kbd> run or pause, <kbd>F9</kbd> toggle a breakpoint on the cursor line, <kbd>Ctrl</kbd>+<kbd>S</kbd> assemble now (it also reassembles as you type), <kbd>F2</kbd> open or close the instruction reference, <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>1</kbd>…<kbd>5</kbd> jump to a tab (also from inside the editor). With the memory table focused, the arrow keys move one row and <kbd>Page Up</kbd>/<kbd>Page Down</kbd> one page.

The interface is split into five tabs: **Code** (editor and machine code), **Processor** (datapath and pipeline chart), **Memory**, **Cache** and **I/O** (peripherals). The registers and the console stay pinned beside whichever tab is open, and the run controls and shortcuts work from all of them; the open tab is remembered between visits. Panels can be resized by dragging the small handles between them: the register column, the editor against its machine-code column, the editor height, the console, the memory table and the pipeline chart. Sizes are remembered, kept within sensible limits when the window shrinks, and a double click on a handle restores the default; the handles also work from the keyboard (arrow keys, <kbd>Shift</kbd> for larger steps, <kbd>Home</kbd>/<kbd>End</kbd> for the minimum and maximum).

The whole page works from the keyboard: the first <kbd>Tab</kbd> offers a skip link straight into the editor (switching to the Code tab if needed), the arrow keys move between tabs, and <kbd>Esc</kbd> then <kbd>Tab</kbd> leaves the editor (inside it, <kbd>Tab</kbd> indents). The theme follows the operating system unless you pin light or dark in the top bar; the choice is remembered and applied before the first paint. Both themes meet WCAG AA contrast, motion is limited to what `prefers-reduced-motion` allows, and the layout collapses to a single column on phones.

### Supported assembly

- Registers by number (`x0`–`x31`) or ABI name (`zero`, `ra`, `sp`, `a0`, `fp`…).
- Numbers in decimal, `0x` hex, `0b` binary, `0o` octal and character literals (`'A'`, `'\n'`).
- Sections: `.text`, `.data`, `.rodata`, `.bss`, `.section`.
- Data: `.byte`, `.half`, `.word`, `.dword` / `.quad`, `.string` / `.asciz`, `.ascii`, `.space` / `.zero`, `.align`, `.balign`.
- Symbols: labels, numeric local labels (`1:` referenced as `1b` backwards or `1f` forwards), `.equ` / `.set` constants, `.globl`.
- Expressions: `+ - * /`, `<< >>`, `& | ^`, unary `-` and `~`, parentheses, evaluated in 64-bit two's complement like GNU as (so masks such as `0xffffffff80000000 & 0xffffffff` work); the instruction or directive then checks that the result fits.
- Relocation modifiers: `%hi(expr)` and `%lo(expr)`.
- Several statements on one line separated by `;`, and `.option` (accepted for compatibility with compiler output, `rvc`, `norvc`, `push` and `pop` included; it changes nothing, since compressed instructions are only emitted where they are written).
- Compressed instructions by their `c.` name with GNU as syntax (`c.addi a0, 4`, `c.lw a2, 0(a0)`, `c.jal label`), only when the ISA includes C; anything else is an error at its line and column, including a register outside `x8`–`x15` in a 3-bit field. In `.text`, `.align` pads with `c.nop` where 2 bytes are left.
- Register-register ALU instructions with an immediate operand assemble as their immediate form, as in GNU as (`add a0, a1, 5` is `addi`).
- Pseudo-instructions: `nop`, `li`, `la`, `lla`, `mv`, `not`, `neg`, `seqz`, `snez`, `sltz`, `sgtz`, `beqz`, `bnez`, `blez`, `bgez`, `bltz`, `bgtz`, `bgt`, `ble`, `bgtu`, `bleu`, `j`, `jal label`, `jr rs[, imm]`, `jalr rs`, `ret`, `call`, `tail`, and the global load/store forms (`lw a0, label`, `sw a0, label, t0`). On RV64 also `sext.w`, `negw`, and `ld`, `lwu` and `sd` with a label; `li` loads any 64-bit constant.

Memory layout: `.text` starts at `0x00000000` and `.data` at `0x10000000`, on both bases. On RV64 the peripherals are at `0xffffffffffff0000`, and an address that is not the sign extension of a 32-bit one has no memory behind it. Alignment gaps inside `.text` are filled with `nop`, so code after `.align` runs as expected.

## Using the crates

```rust
use rv_asm::assemble;
use rv_isa::RegisterStyle;

let program = assemble("li a0, 100000\necall").map_err(|errors| errors[0].to_string())?;
for entry in &program.listing {
    println!("{:08x} {}", entry.address, entry.instruction.disassemble(entry.address, RegisterStyle::Abi));
}
```

`Program` contains the `.text` and `.data` segments as bytes, the label table and the listing; `Program::line_at(address)` and `Program::addresses_of_line(line)` map between machine code and source.

## Development

```bash
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace

cd web
npm run wasm && npm run lint && npm run typecheck && npm test && npm run build
npx playwright install chromium   # once
npm run e2e                       # UI flows, axe accessibility and keyboard checks against the production build
npm run screenshots               # regenerate the README images from the production build
```

The screenshots are scripted Playwright flows (`web/screenshots/`) that load an example, pick a model and step a fixed number of cycles, so regenerating them gives the same pictures unless the interface itself changed.

CI runs the same checks on every push to `main`.

The riscv-tests live preprocessed in `crates/rv-core/tests/riscv-tests` (with their BSD license and the upstream commit). To refresh them from a newer upstream checkout:

```bash
git clone https://github.com/riscv-software-src/riscv-tests /tmp/riscv-tests
scripts/vendor-riscv-tests.sh /tmp/riscv-tests
cargo test -p rv-core --test riscv_tests
```

`fence_i` (needs Zifencei) and `ma_data` (misaligned accesses, which rvscope reports as an error) are left out.

## Troubleshooting

- **`wasm-pack: command not found`** — install it from its release page or with `cargo install wasm-pack`, and make sure `~/.cargo/bin` is on your `PATH`.
- **The web app shows "no se pudo cargar el núcleo"** — the wasm package has not been built; run `npm run wasm` inside `web/` before `npm run dev`.
- **`error: can't find crate for core` when building the wasm** — the WebAssembly target is missing: `rustup target add wasm32-unknown-unknown`.
- **`li a0, label` is rejected** — `li` loads constants; use `la a0, label` to load an address.

## License

[MIT](LICENSE) © juanmmm21

The preprocessed riscv-tests in `crates/rv-core/tests/riscv-tests` are © The Regents of the University of California and distributed under their own [BSD license](crates/rv-core/tests/riscv-tests/LICENSE).
