//! RV64 en el ensamblador: que la base RV32 rechace lo de 64 bits con línea y columna, que con
//! RV64 se codifique como dice la especificación y que `li`, `la` y las pseudos den el valor exacto.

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

fn errors_with(source: &str, isa: Isa) -> Vec<AsmError> {
    match assemble_with_isa(source, Layout::default(), isa) {
        Ok(program) => panic!("debía fallar y ensambló: {:#?}", program.listing),
        Err(errors) => errors,
    }
}

#[test]
fn compressed_instructions_of_the_other_base_are_an_error() {
    // c.ld no existe en RV32C: error en el nombre, y reserva sus 2 bytes para que la etiqueta
    // no se mueva.
    let errors = errors_with("c.nop\n  c.ld a0, 8(a1)\nc.j fin\nfin: c.nop", Isa::RV32IMC);
    assert_eq!(errors.len(), 1);
    assert_eq!(
        (errors[0].line, errors[0].column, errors[0].length),
        (2, 3, 4)
    );
    assert_eq!(
        errors[0].message,
        "«c.ld» es una comprimida de RV64 y la ISA es RV32IMC"
    );
    // c.jal no existe en RV64C: en su hueco está c.addiw.
    let errors = errors_with("c.jal fin\nfin: c.nop", Isa::RV64IMC);
    assert_eq!(errors.len(), 1);
    assert_eq!(
        errors[0].message,
        "«c.jal» solo existe en RV32 y la ISA es RV64IMC"
    );
}

#[test]
fn rv64c_encodes_its_compressed_instructions() {
    let program = match assemble_with_isa(
        "c.ld a0, 8(a1)\nc.sd a0, 16(s1)\nc.addiw a0, 1\nc.subw a0, a1\nc.addw a0, a1\n\
         c.ldsp ra, 24(sp)\nc.sdsp ra, 24(sp)\nc.slli a0, 32\nc.srli s0, 63",
        Layout::default(),
        Isa::RV64IMC,
    ) {
        Ok(program) => program,
        Err(errors) => panic!("errores inesperados: {errors:#?}"),
    };
    let words: Vec<u32> = program.listing.iter().map(|entry| entry.word).collect();
    assert_eq!(
        words,
        [
            0x6588, 0xe888, 0x2505, 0x9d0d, 0x9d2d, 0x60e2, 0xec06, 0x1502, 0x907d
        ]
    );
    let expanded = program.listing[5]
        .instruction
        .disassemble(0, RegisterStyle::Abi);
    assert_eq!(expanded, "ld ra, 24(sp)");
    // El mismo desplazamiento de 32 posiciones no cabe en RV32C.
    let error = &errors_with("c.slli a0, 32", Isa::RV32IMC)[0];
    assert!(error.message.contains("0 a 31"), "{}", error.message);
}

fn errors_64(source: &str) -> Vec<AsmError> {
    match assemble_with_isa(source, Layout::default(), Isa::RV64IM) {
        Ok(program) => panic!("debía fallar y ensambló: {:#?}", program.listing),
        Err(errors) => errors,
    }
}

/// Ejecuta en 64 bits las instrucciones que puede emitir `li` y devuelve `a0`.
fn run_li(program: &Program) -> i64 {
    use rv_isa::Mnemonic as M;
    let mut a0 = 0i64;
    for entry in &program.listing {
        let imm = i64::from(entry.instruction.imm);
        let source = if entry.instruction.rs1 == rv_isa::Reg::ZERO {
            0
        } else {
            a0
        };
        a0 = match entry.instruction.mnemonic {
            // `lui` y `addiw` dejan un resultado de 32 bits con el signo extendido.
            M::Lui => imm,
            M::Addi => source.wrapping_add(imm),
            M::Addiw => i64::from(source.wrapping_add(imm) as i32),
            M::Slli => source << imm,
            other => panic!("li no debería usar {other:?}"),
        };
    }
    a0
}

fn li_64(value: &str) -> (i64, usize) {
    let program = ok_64(&format!("li a0, {value}"));
    (run_li(&program), program.listing.len())
}

#[test]
fn li_loads_any_64_bit_value() {
    assert_eq!(li_64("0x80000000"), (0x8000_0000, 2));
    assert_eq!(li_64("0xffffffff"), (0xffff_ffff, 3));
    assert_eq!(li_64("-1"), (-1, 1));
    assert_eq!(li_64("0x7fffffff"), (0x7fff_ffff, 2));
    assert_eq!(li_64("-2147483648"), (i64::from(i32::MIN), 1));
    assert_eq!(li_64("0x100000000"), (1 << 32, 2));
    assert_eq!(li_64("0x123456789abcdef0").0, 0x1234_5678_9abc_def0);
    assert_eq!(li_64("0x7fffffffffffffff"), (i64::MAX, 3));
    assert_eq!(li_64("0x8000000000000000"), (i64::MIN, 2));
    assert_eq!(
        li_64("0xfedcba9876543210").0,
        0xfedc_ba98_7654_3210_u64 as i64
    );
    // Nunca pasa de 8 instrucciones (lui, addiw y tres parejas de slli y addi).
    let mut seed = 0x9e37_79b9_7f4a_7c15_u64;
    for _ in 0..2000 {
        // Generador congruencial: el test es determinista y recorre valores de todo tipo.
        seed = seed
            .wrapping_mul(6_364_136_223_846_793_005)
            .wrapping_add(1_442_695_040_888_963_407);
        for value in [seed, seed >> 17, seed & 0xffff_0000_ffff_f000, !seed >> 40] {
            let (loaded, count) = li_64(&format!("0x{value:x}"));
            assert_eq!(loaded as u64, value, "li a0, 0x{value:x}");
            assert!(count <= 8, "0x{value:x}: {count} instrucciones");
        }
    }
}

#[test]
fn li_matches_rv32_when_the_value_fits() {
    // Mismas instrucciones salvo que la suma tras `lui` es `addiw`, la de gas en RV64.
    for value in [
        "0",
        "2047",
        "-2048",
        "100000",
        "0x12345000",
        "-100000",
        "0x7ffff800",
    ] {
        let rv32 = ok_in32(&format!("li a0, {value}"));
        let rv64 = ok_64(&format!("li a0, {value}"));
        let names = |program: &Program| -> Vec<&'static str> {
            program
                .listing
                .iter()
                .map(|entry| match entry.instruction.mnemonic.spec().name {
                    "addiw" => "addi",
                    name => name,
                })
                .collect()
        };
        assert_eq!(names(&rv32), names(&rv64), "li a0, {value}");
        let imms = |program: &Program| -> Vec<i32> {
            program
                .listing
                .iter()
                .map(|entry| entry.instruction.imm)
                .collect()
        };
        assert_eq!(imms(&rv32), imms(&rv64), "li a0, {value}");
    }
}

fn ok_in32(source: &str) -> Program {
    match assemble(source) {
        Ok(program) => program,
        Err(errors) => panic!("errores inesperados: {errors:#?}"),
    }
}

#[test]
fn li_out_of_range_is_still_an_error_in_rv32() {
    let errors = errors_32("li a0, 0x100000000");
    assert_eq!(errors.len(), 1);
    assert_eq!((errors[0].line, errors[0].column), (1, 8));
    assert!(errors[0].message.contains("no cabe en 32 bits"));
}

#[test]
fn la_and_label_loads_work_in_rv64() {
    let source = ".data\nvalor: .dword 0x1122334455667788\n.text\nla a0, valor\nld a1, valor\n\
                  sd a1, valor, t0\nlwu a2, valor";
    let rv64 = ok_64(source);
    let names: Vec<&str> = rv64
        .listing
        .iter()
        .map(|entry| entry.instruction.mnemonic.spec().name)
        .collect();
    assert_eq!(
        names,
        [
            "auipc", "addi", "auipc", "ld", "auipc", "sd", "auipc", "lwu"
        ]
    );
    let pseudos: Vec<_> = rv64.listing.iter().map(|entry| entry.pseudo).collect();
    assert_eq!(pseudos[2..4], [Some("ld"), Some("ld")]);
    // `la` da las mismas palabras en las dos bases: el mapa de memoria es el mismo.
    let rv32 = ok_in32(".data\nvalor: .dword 1\n.text\nla a0, valor");
    assert_eq!(rv32.listing[0].word, rv64.listing[0].word);
    assert_eq!(rv32.listing[1].word, rv64.listing[1].word);
    assert_eq!(
        rv64.data.bytes[..8],
        0x1122_3344_5566_7788_u64.to_le_bytes()
    );
}

#[test]
fn la_beyond_two_gib_is_an_error_in_rv64() {
    let layout = Layout {
        text_base: 0x0000_0000,
        data_base: 0x9000_0000,
    };
    let source = ".data\nlejos: .word 1\n.text\nla a0, lejos";
    let errors = match assemble_with_isa(source, layout, Isa::RV64IM) {
        Ok(program) => panic!("debía fallar: {:#?}", program.listing),
        Err(errors) => errors,
    };
    assert_eq!(errors.len(), 1);
    assert_eq!((errors[0].line, errors[0].column), (4, 8));
    assert!(
        errors[0].message.contains("auipc no llega"),
        "{}",
        errors[0].message
    );
    // En RV32 la suma da la vuelta y llega igual.
    assert!(assemble_with_isa(source, layout, Isa::default()).is_ok());
}

#[test]
fn rv64_pseudo_instructions() {
    let program = ok_64("sext.w a0, a1\nnegw t0, t1\naddw a0, a1, 5\nsraw a0, a0, 3");
    let words: Vec<u32> = program.listing.iter().map(|entry| entry.word).collect();
    // addiw a0, a1, 0 / subw t0, x0, t1 / addiw a0, a1, 5 / sraiw a0, a0, 3
    assert_eq!(words, [0x0005_851b, 0x4060_02bb, 0x0055_851b, 0x4035_551b]);
    let pseudos: Vec<_> = program.listing.iter().map(|entry| entry.pseudo).collect();
    assert_eq!(pseudos, [Some("sext.w"), Some("negw"), None, None]);
}

#[test]
fn rv64_pseudo_instructions_are_an_error_in_rv32() {
    let errors = errors_32("  sext.w a0, a1\nnegw a0, a1\nbeq a0, a1, fin\nfin: nop");
    assert_eq!(errors.len(), 2);
    assert_eq!(
        (errors[0].line, errors[0].column, errors[0].length),
        (1, 3, 6)
    );
    assert_eq!(
        errors[0].message,
        "«sext.w» es una pseudoinstrucción de RV64 y la ISA es RV32IM"
    );
    assert_eq!(errors[1].line, 2);
}

#[test]
fn rv64_rejects_what_does_not_fit() {
    // `slliw` sigue limitada a 31 aunque la base sea de 64 bits.
    let errors = errors_64("slliw a0, a0, 32");
    assert_eq!(errors.len(), 1);
    assert_eq!(errors[0].line, 1);
}
