//! Comprimidas de la extensión C en el ensamblador (ADR 0007).

use rv_asm::{AsmError, Layout, Program, assemble, assemble_with_isa};
use rv_isa::{CompressedInstruction, Isa, RegisterStyle, is_compressed};

fn ok_c(source: &str) -> Program {
    match assemble_with_isa(source, Layout::default(), Isa::RV32IMC) {
        Ok(program) => program,
        Err(errors) => panic!("errores inesperados: {errors:#?}"),
    }
}

fn errors_c(source: &str) -> Vec<AsmError> {
    match assemble_with_isa(source, Layout::default(), Isa::RV32IMC) {
        Ok(program) => panic!("debía fallar y ensambló: {:#?}", program.listing),
        Err(errors) => errors,
    }
}

fn only_error(errors: Vec<AsmError>) -> AsmError {
    let [error] = errors.as_slice() else {
        panic!("se esperaba un único error: {errors:#?}");
    };
    error.clone()
}

#[test]
fn compressed_need_the_c_extension() {
    let errors = match assemble("addi a0, a0, 1\n  c.addi a0, 1") {
        Ok(program) => panic!("debía fallar: {:#?}", program.listing),
        Err(errors) => errors,
    };
    let error = only_error(errors);
    assert_eq!((error.line, error.column, error.length), (2, 3, 6));
    assert!(error.message.contains("extensión C"), "{}", error.message);
    assert!(error.message.contains("RV32IM"), "{}", error.message);
}

#[test]
fn compressed_take_two_bytes_and_mix_with_full_instructions() {
    let program = ok_c(
        "start: c.li a0, 1
        addi a0, a0, 1
        c.nop
        c.addi a0, -1
        end: c.beqz a0, start
        c.j end",
    );
    assert_eq!(program.isa, Isa::RV32IMC);
    let layout: Vec<(u32, u32)> = program
        .listing
        .iter()
        .map(|entry| (entry.address, entry.size()))
        .collect();
    assert_eq!(layout, [(0, 2), (2, 4), (6, 2), (8, 2), (10, 2), (12, 2)]);
    assert_eq!(program.text.bytes.len(), 14);
    assert_eq!(program.labels["end"], 10);
    // Una de 32 bits en una dirección que no es múltiplo de 4.
    assert_eq!(
        program.text.bytes[2..6],
        program.listing[1].word.to_le_bytes()
    );
    let text: Vec<String> = program
        .listing
        .iter()
        .map(|entry| match entry.compressed {
            Some(compressed) => compressed.disassemble(entry.address, RegisterStyle::Abi),
            None => entry
                .instruction
                .disassemble(entry.address, RegisterStyle::Abi),
        })
        .collect();
    assert_eq!(
        text,
        [
            "c.li a0, 1",
            "addi a0, a0, 1",
            "c.nop",
            "c.addi a0, -1",
            "c.beqz a0, 0x0",
            "c.j 0xa"
        ]
    );
    // Lo que se ejecuta es la expansión.
    assert_eq!(
        program.listing[0]
            .instruction
            .disassemble(0, RegisterStyle::Abi),
        "addi a0, zero, 1"
    );
    assert_eq!(
        program.listing[4]
            .instruction
            .disassemble(10, RegisterStyle::Abi),
        "beq a0, zero, 0x0"
    );
}

#[test]
fn every_legal_half_word_reassembles_bit_for_bit() {
    let legal: Vec<(u16, CompressedInstruction)> = (0..=u16::MAX)
        .filter(|half| is_compressed(*half))
        .filter_map(|half| {
            CompressedInstruction::decode(half)
                .ok()
                .map(|instruction| (half, instruction))
        })
        .collect();
    let source: String = legal
        .iter()
        .enumerate()
        .map(|(index, (_, instruction))| {
            let pc = 2 * index as u32;
            instruction.disassemble(pc, RegisterStyle::Numeric) + "\n"
        })
        .collect();
    let program = ok_c(&source);
    assert_eq!(program.listing.len(), legal.len());
    for (entry, (half, instruction)) in program.listing.iter().zip(&legal) {
        assert_eq!(entry.word, u32::from(*half), "en {:#x}", entry.address);
        assert_eq!(entry.compressed, Some(*instruction));
        assert_eq!(entry.instruction, instruction.expand());
    }
}

#[test]
fn gas_syntax_forms() {
    let program = ok_c(
        "c.lui s0, 0xfffe1
        c.lui s0, -31
        c.lui a5, 0x1f
        c.andi s0, ~0x10
        c.addi16sp sp, -48
        c.addi4spn a0, sp, 12
        c.lwsp ra, 12(sp)
        c.swsp ra, (sp)
        c.lw a0, 4(a1)
        c.sw a0, (a1)
        c.mv a0, a1
        c.add a0, a1
        c.sub s0, s1
        c.slli a0, 31
        c.jr ra
        c.jalr t0
        c.ebreak",
    );
    let text: Vec<String> = program
        .listing
        .iter()
        .filter_map(|entry| {
            entry
                .compressed
                .map(|compressed| compressed.disassemble(entry.address, RegisterStyle::Abi))
        })
        .collect();
    assert_eq!(
        text,
        [
            "c.lui s0, 0xfffe1",
            "c.lui s0, 0xfffe1",
            "c.lui a5, 0x1f",
            "c.andi s0, -17",
            "c.addi16sp sp, -48",
            "c.addi4spn a0, sp, 12",
            "c.lwsp ra, 12(sp)",
            "c.swsp ra, 0(sp)",
            "c.lw a0, 4(a1)",
            "c.sw a0, 0(a1)",
            "c.mv a0, a1",
            "c.add a0, a1",
            "c.sub s0, s1",
            "c.slli a0, 31",
            "c.jr ra",
            "c.jalr t0",
            "c.ebreak",
        ]
    );
    // Las de dos operandos leen y escriben el mismo registro.
    assert_eq!(
        program.listing[11]
            .instruction
            .disassemble(0, RegisterStyle::Abi),
        "add a0, a0, a1"
    );
}

#[test]
fn errors_point_at_the_operand_that_does_not_fit() {
    let cases: [(&str, usize, usize, &str); 10] = [
        ("c.lw t0, 0(a0)", 6, 2, "x8 a x15"),
        ("c.addi a0, 0", 12, 1, "cero"),
        ("c.addi zero, 1", 8, 4, "zero"),
        ("c.lui sp, 1", 7, 2, "sp"),
        ("c.lui a0, 0x20", 11, 4, "c.lui"),
        ("c.lw a0, 6(a1)", 10, 5, "múltiplo"),
        ("c.lwsp a0, 4(a1)", 12, 5, "sp"),
        ("c.addi4spn a0, a1, 4", 16, 2, "sp"),
        ("c.addi a0, a1, 1", 1, 16, "c.addi rd, nzimm"),
        ("c.flw fa0, 0(a0)", 1, 5, "RV32C"),
    ];
    for (source, column, length, needle) in cases {
        let error = only_error(errors_c(source));
        assert_eq!(
            (error.line, error.column, error.length),
            (1, column, length),
            "{source}: {error}"
        );
        assert!(
            error.message.contains(needle),
            "{source}: {}",
            error.message
        );
    }
}

#[test]
fn branches_out_of_range_are_errors() {
    let far = "c.j end\n.space 2048\nend: c.nop";
    let error = only_error(errors_c(far));
    assert_eq!((error.line, error.column), (1, 5));
    let near = "c.j end\n.space 2044\nend: c.nop";
    assert_eq!(ok_c(near).labels["end"], 2046);
}

#[test]
fn errors_do_not_shift_the_addresses_that_follow() {
    let errors = errors_c("c.lw t0, 0(a0)\nc.j 1f\nc.addi a0, 0\n1: c.nop");
    assert_eq!(errors.len(), 2);
    assert_eq!((errors[0].line, errors[1].line), (1, 3));
}

#[test]
fn align_padding_uses_c_nop_where_a_nop_does_not_fit() {
    let program = ok_c("c.nop\n.align 3\nend: c.nop\n.balign 4\naddi a0, a0, 1");
    assert_eq!(program.labels["end"], 8);
    let bytes = &program.text.bytes;
    // c.nop escrito, c.nop de relleno en 2 y nop en 4..8.
    assert_eq!(bytes[0..2], [0x01, 0x00]);
    assert_eq!(bytes[2..4], [0x01, 0x00]);
    assert_eq!(bytes[4..8], 0x0000_0013u32.to_le_bytes());
    assert_eq!(bytes[8..10], [0x01, 0x00]);
    assert_eq!(bytes[10..12], [0x01, 0x00]);
    assert_eq!(program.listing.last().map(|entry| entry.address), Some(12));
}

#[test]
fn without_c_instructions_stay_word_aligned() {
    let program = match assemble("nop\n.align 3\nend: nop") {
        Ok(program) => program,
        Err(errors) => panic!("{errors:#?}"),
    };
    assert_eq!(program.isa, Isa::RV32IM);
    assert!(program.listing.iter().all(|entry| entry.size() == 4));
    assert_eq!(program.text.bytes[4..8], 0x0000_0013u32.to_le_bytes());
}

#[test]
fn option_directives_are_accepted_without_effect() {
    let program =
        ok_c(".option push\n.option norvc\nc.nop\n.option rvc\naddi a0, a0, 1\n.option pop");
    assert_eq!(program.listing.len(), 2);
    assert_eq!(program.listing[0].size(), 2);
}
