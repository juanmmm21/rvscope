//! Instrucciones de RV64 en el ensamblador: de momento, que la base RV32 las rechace con línea y
//! columna y que con RV64 las instrucciones reales se codifiquen como dice la especificación.

use rv_asm::{AsmError, Layout, Program, assemble, assemble_with_isa};
use rv_isa::{Isa, RegisterStyle};

fn ok_64(source: &str) -> Program {
    match assemble_with_isa(source, Layout::default(), Isa::RV64IM) {
        Ok(program) => program,
        Err(errors) => panic!("errores inesperados: {errors:#?}"),
    }
}

fn errors_32(source: &str) -> Vec<AsmError> {
    match assemble(source) {
        Ok(program) => panic!("debía fallar y ensambló: {:#?}", program.listing),
        Err(errors) => errors,
    }
}

#[test]
fn rv64_instructions_are_an_error_in_rv32() {
    let errors = errors_32("addi a0, a0, 1\n  ld a0, 8(sp)\n  addw a0, a0, a1\nnop");
    assert_eq!(errors.len(), 2);
    let ld = &errors[0];
    assert_eq!((ld.line, ld.column, ld.length), (2, 3, 2));
    assert_eq!(
        ld.message,
        "«ld» es una instrucción de RV64 y la ISA es RV32IM"
    );
    assert_eq!(errors[1].line, 3);
    assert!(
        errors[1].message.contains("«addw»"),
        "{}",
        errors[1].message
    );
}

#[test]
fn errors_keep_the_addresses_that_follow() {
    // La que falla reserva sus 4 bytes, así que la etiqueta no se mueve y no salen errores
    // en cascada.
    let errors = errors_32("ld a0, 0(sp)\nbeq a0, a1, fin\nfin: nop");
    assert_eq!(errors.len(), 1);
    assert_eq!(errors[0].line, 1);
}

#[test]
fn rv64_encodes_its_instructions() {
    let program = ok_64(
        "ld a0, 8(sp)\nsd ra, 8(sp)\nlwu t0, 4(a0)\naddiw a0, a0, 1\naddw a0, a0, a1\n\
         mulw a0, a0, a1\nslli a0, a0, 63\nsrai a0, a0, 32\nslliw t0, a0, 31",
    );
    let words: Vec<u32> = program.listing.iter().map(|entry| entry.word).collect();
    assert_eq!(
        words,
        [
            0x0081_3503,
            0x0011_3423,
            0x0045_6283,
            0x0015_051b,
            0x00b5_053b,
            0x02b5_053b,
            0x03f5_1513,
            0x4205_5513,
            0x01f5_129b,
        ]
    );
    assert_eq!(program.isa, Isa::RV64IM);
    let text = program.listing[7]
        .instruction
        .disassemble(0, RegisterStyle::Abi);
    assert_eq!(text, "srai a0, a0, 32");
}

#[test]
fn shift_amounts_follow_the_base() {
    let error = &errors_32("slli a0, a0, 32")[0];
    assert!(error.message.contains("0 a 31"), "{}", error.message);
    let errors = match assemble_with_isa(
        "slliw a0, a0, 32\nslli a0, a0, 64",
        Layout::default(),
        Isa::RV64IM,
    ) {
        Ok(program) => panic!("debía fallar: {:#?}", program.listing),
        Err(errors) => errors,
    };
    assert_eq!(errors.len(), 2);
    assert!(
        errors[0].message.contains("0 a 31"),
        "{}",
        errors[0].message
    );
    assert!(
        errors[1].message.contains("0 a 63"),
        "{}",
        errors[1].message
    );
}
