//! La extensión C en el modelo de un ciclo (ADR 0007): activarla no cambia nada en un programa
//! que no use comprimidas, y una comprimida hace exactamente lo mismo que la instrucción de 32
//! bits a la que equivale; solo ocupa la mitad.

#![allow(clippy::unwrap_used)]

use std::fs;
use std::path::PathBuf;

use rv_asm::{Layout, Program, assemble_with_isa};
use rv_core::{INITIAL_SP, Processor, Retired, RunOutcome, SingleCycle};
use rv_isa::{Isa, Mnemonic, Reg};

const MAX_CYCLES: u64 = 200_000;

fn program(source: &str, isa: Isa) -> Program {
    assemble_with_isa(source, Layout::default(), isa)
        .unwrap_or_else(|errors| panic!("{isa}:\n{source}\n{errors:?}"))
}

/// Ejecuta con toda la entrada dada desde el principio y devuelve la máquina y lo retirado.
fn run(program: &Program, input: &str) -> (SingleCycle, RunOutcome, Vec<Retired>) {
    let mut cpu = SingleCycle::new(program).unwrap();
    cpu.console_mut().push_input(input);
    cpu.console_mut().close_input();
    let mut retired = Vec::new();
    while cpu.halt().is_none() && cpu.stats().cycles < MAX_CYCLES {
        retired.extend(cpu.step());
    }
    let outcome = cpu.run(0);
    (cpu, outcome, retired)
}

#[test]
fn examples_run_the_same_with_c_on() {
    let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../examples");
    let mut files: Vec<PathBuf> = fs::read_dir(&dir)
        .unwrap()
        .map(|entry| entry.unwrap().path())
        .filter(|path| path.extension().is_some_and(|ext| ext == "s"))
        .collect();
    files.sort();
    assert!(files.len() >= 6, "{files:?}");
    for file in files {
        let source = fs::read_to_string(&file).unwrap();
        // El de comprimidas solo existe con C: lo prueba `examples.rs` en todos los modelos.
        if assemble_with_isa(&source, Layout::default(), Isa::RV32IM).is_err() {
            continue;
        }
        let plain = program(&source, Isa::RV32IM);
        let with_c = program(&source, Isa::RV32IMC);
        assert_eq!(
            plain.text, with_c.text,
            "{file:?}: el código cambia al activar C"
        );
        let (reference, reference_outcome, reference_trace) = run(&plain, "10\n");
        let (cpu, outcome, trace) = run(&with_c, "10\n");
        let context = format!("{file:?} con C no se ejecuta igual");
        assert_eq!(outcome, reference_outcome, "{context}");
        assert_eq!(trace, reference_trace, "{context}");
        assert_eq!(cpu.stats(), reference.stats(), "{context}");
        let (state, expected) = (cpu.state(), reference.state());
        assert_eq!(state.pc, expected.pc, "{context}");
        assert_eq!(state.registers, expected.registers, "{context}");
        assert!(state.memory == expected.memory, "memoria. {context}");
        assert!(state.console == expected.console, "consola. {context}");
    }
}

/// El mismo cálculo escrito con comprimidas y con las de 32 bits a las que equivalen: suma de un
/// vector de la pila, desplazamientos, lógicas y la pila con `c.swsp`/`c.lwsp`.
const COMPRESSED: &str = "
        c.addi16sp sp, -32
        c.li    a0, 0
        c.li    a1, 5
        c.addi4spn a2, sp, 8
fill:   c.sw    a1, 0(a2)
        c.addi  a2, 4
        c.addi  a1, -1
        c.bnez  a1, fill
        c.addi4spn a2, sp, 8
        c.li    a3, 5
sum:    c.lw    a4, 0(a2)
        c.add   a0, a4
        c.addi  a2, 4
        c.addi  a3, -1
        c.bnez  a3, sum
        c.mv    s0, a0
        c.slli  s0, 3
        c.srai  s0, 1
        c.andi  s0, 0x1c
        c.lui   s1, 0xfffff
        c.srli  s1, 4
        c.xor   s1, s0
        c.swsp  s1, 4(sp)
        c.lwsp  a5, 4(sp)
        c.sub   a5, a0
        c.addi16sp sp, 32
        c.li    a7, 10
        ecall
";

const EXPANDED: &str = "
        addi    sp, sp, -32
        addi    a0, zero, 0
        addi    a1, zero, 5
        addi    a2, sp, 8
fill:   sw      a1, 0(a2)
        addi    a2, a2, 4
        addi    a1, a1, -1
        bne     a1, zero, fill
        addi    a2, sp, 8
        addi    a3, zero, 5
sum:    lw      a4, 0(a2)
        add     a0, a0, a4
        addi    a2, a2, 4
        addi    a3, a3, -1
        bne     a3, zero, sum
        add     s0, zero, a0
        slli    s0, s0, 3
        srai    s0, s0, 1
        andi    s0, s0, 0x1c
        lui     s1, 0xfffff
        srli    s1, s1, 4
        xor     s1, s1, s0
        sw      s1, 4(sp)
        lw      a5, 4(sp)
        sub     a5, a5, a0
        addi    sp, sp, 32
        addi    a7, zero, 10
        ecall
";

#[test]
fn compressed_code_computes_what_its_expansion_computes() {
    let compressed = program(COMPRESSED, Isa::RV32IMC);
    let expanded = program(EXPANDED, Isa::RV32IM);
    assert_eq!(
        compressed.text.bytes.len() + 2 * 27,
        expanded.text.bytes.len()
    );
    let (small, small_outcome, small_trace) = run(&compressed, "");
    let (large, large_outcome, large_trace) = run(&expanded, "");
    assert!(
        matches!(small_outcome, RunOutcome::Halted(_)),
        "{small_outcome:?}"
    );
    assert!(
        matches!(large_outcome, RunOutcome::Halted(_)),
        "{large_outcome:?}"
    );
    assert_eq!(small.state().registers, large.state().registers);
    assert_eq!(small.state().registers.read(Reg::A0), 15);
    // El código ocupa distinto; lo que el programa escribe es el trozo de pila que usa.
    let stack = |cpu: &SingleCycle| cpu.state().memory.peek(INITIAL_SP - 32, 32);
    assert_eq!(stack(&small), stack(&large));
    assert_eq!(small.stats(), large.stats());
    // Paso a paso, cada comprimida retira su expansión con los mismos efectos; solo cambia el
    // desplazamiento de los saltos, porque el código mide menos.
    assert_eq!(small_trace.len(), large_trace.len());
    let shape = |retired: &Retired| {
        let instruction = retired.instruction;
        let imm = (instruction.mnemonic != Mnemonic::Bne).then_some(instruction.imm);
        (
            instruction.mnemonic,
            instruction.rd,
            instruction.rs1,
            instruction.rs2,
            imm,
        )
    };
    for (short, long) in small_trace.iter().zip(&large_trace) {
        assert_eq!(shape(short), shape(long));
        assert_eq!(short.register_write, long.register_write);
        assert_eq!(short.data_access, long.data_access);
        if short.instruction.mnemonic != Mnemonic::Bne {
            assert_eq!(short.next_pc, short.pc + u64::from(short.length()));
        }
    }
    // Todo es comprimido salvo la `ecall`, que no tiene forma de 16 bits.
    let plain: Vec<&Retired> = small_trace
        .iter()
        .filter(|r| r.compressed.is_none())
        .collect();
    assert_eq!(plain.len(), 1);
    assert_eq!(plain[0].instruction.mnemonic, Mnemonic::Ecall);
}
