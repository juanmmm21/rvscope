//! Contenido de la chuleta de instrucciones: todo sale de las tablas que usan el ensamblador y el
//! simulador (`rv-isa`, `rv-asm` y las ecalls de `rv-core`), así que la chuleta no puede anunciar
//! nada que rvscope no admita ni olvidarse de algo que sí admite.

use rv_asm::{DIRECTIVES, DirectiveSpec, Layout, assemble, assemble_with_isa};
use rv_core::{SYSCALLS, SyscallInfo};
use rv_isa::{
    Base, CFormat, COMPRESSED_INSTRUCTIONS, CompressedField, CompressedSpec, EncodedField,
    Extension, Format, Group, INSTRUCTIONS, InstructionSpec, Isa, PSEUDO_INSTRUCTIONS, PseudoSpec,
    REGISTERS, RegisterInfo,
};
use serde::Serialize;

#[derive(Clone, Debug, Serialize)]
pub struct CheatSheet {
    /// En el orden de [`Group::ALL`] y, dentro de cada grupo, en el de la tabla. De momento
    /// solo las de RV32: las de RV64 entran con la web de 64 bits, cuando se puedan ejecutar.
    pub groups: Vec<CheatGroup>,
    /// Extensión C, en el orden de su tabla. Siempre está, aunque la ISA elegida no la tenga: la
    /// chuleta es la de todo lo que rvscope admite.
    pub compressed: Vec<CheatCompressed>,
    pub pseudo_instructions: Vec<&'static PseudoSpec>,
    pub directives: &'static [DirectiveSpec],
    pub syscalls: &'static [SyscallInfo],
    pub registers: &'static [RegisterInfo],
}

#[derive(Clone, Debug, Serialize)]
pub struct CheatGroup {
    pub id: Group,
    pub title: &'static str,
    pub instructions: Vec<CheatInstruction>,
}

#[derive(Clone, Debug, Serialize)]
pub struct CheatInstruction {
    pub name: &'static str,
    pub syntax: String,
    pub summary: &'static str,
    pub operation: &'static str,
    pub format: Format,
    pub extension: Extension,
    /// Campos de bits del más alto al más bajo, con los valores fijos que la identifican.
    pub fields: Vec<EncodedField>,
    pub example: &'static str,
    /// Palabra en que se ensambla `example`, para enseñar sus bits campo a campo.
    pub example_word: Option<u32>,
}

/// Una comprimida en la chuleta: como [`CheatInstruction`], pero en vez de la operación lleva
/// la instrucción de 32 bits a la que equivale y lo que el ensamblador exige a sus operandos.
#[derive(Clone, Debug, Serialize)]
pub struct CheatCompressed {
    pub name: &'static str,
    pub syntax: String,
    pub summary: &'static str,
    /// Instrucción equivalente con los nombres de los operandos: `addi rd, rd, nzimm`.
    pub expansion: String,
    pub format: CFormat,
    pub constraints: Vec<String>,
    /// Del bit 15 al 0, sin huecos.
    pub fields: Vec<CompressedField>,
    pub example: &'static str,
    /// Media palabra en que se ensambla `example` con C activada.
    pub example_word: Option<u32>,
}

pub fn cheat_sheet() -> CheatSheet {
    let groups = Group::ALL
        .iter()
        .map(|&group| CheatGroup {
            id: group,
            title: group.title(),
            instructions: INSTRUCTIONS
                .iter()
                .filter(|spec| spec.group == group && spec.available_in(Base::Rv32))
                .map(cheat_instruction)
                .collect(),
        })
        .filter(|group| !group.instructions.is_empty())
        .collect();
    CheatSheet {
        groups,
        // Como las de 32 bits: las de RV64C esperan a que la web pueda elegir RV64.
        compressed: COMPRESSED_INSTRUCTIONS
            .iter()
            .filter(|spec| spec.available_in(Base::Rv32))
            .map(cheat_compressed)
            .collect(),
        pseudo_instructions: PSEUDO_INSTRUCTIONS
            .iter()
            .filter(|pseudo| pseudo.available_in(Base::Rv32))
            .collect(),
        directives: &DIRECTIVES,
        syscalls: SYSCALLS,
        registers: &REGISTERS,
    }
}

fn cheat_instruction(spec: &'static InstructionSpec) -> CheatInstruction {
    CheatInstruction {
        name: spec.name,
        syntax: spec.syntax(),
        summary: spec.summary,
        operation: spec.operation,
        format: spec.format,
        extension: spec.extension,
        fields: spec.fields(),
        example: spec.example(),
        example_word: example_word(spec),
    }
}

// El ejemplo se ensambla de verdad en vez de codificarse a mano: así la ficha enseña lo mismo
// que saldría en el editor. Los saltos apuntan a `label`, que va justo detrás.
fn example_word(spec: &InstructionSpec) -> Option<u32> {
    let source = format!("{}\nlabel: nop\n", spec.example());
    let program = assemble(&source).ok()?;
    program
        .listing
        .first()
        .filter(|entry| entry.instruction.mnemonic == spec.mnemonic)
        .map(|entry| entry.word)
}

fn cheat_compressed(spec: &'static CompressedSpec) -> CheatCompressed {
    CheatCompressed {
        name: spec.name,
        syntax: spec.syntax(),
        summary: spec.summary,
        expansion: spec.expansion_syntax(),
        format: spec.format,
        constraints: spec.constraints(),
        fields: spec.fields(),
        example: spec.example(),
        example_word: compressed_example_word(spec),
    }
}

fn compressed_example_word(spec: &CompressedSpec) -> Option<u32> {
    let source = format!("{}\nlabel: c.nop\n", spec.example());
    let program = assemble_with_isa(&source, Layout::default(), Isa::RV32IMC).ok()?;
    let entry = program.listing.first()?;
    entry
        .compressed
        .filter(|compressed| compressed.mnemonic == spec.mnemonic)
        .map(|_| entry.word)
}

#[cfg(test)]
mod tests {
    use std::collections::HashSet;

    use super::*;

    #[test]
    fn every_instruction_appears_exactly_once() {
        let sheet = cheat_sheet();
        let mut seen = HashSet::new();
        for group in &sheet.groups {
            assert!(!group.instructions.is_empty(), "{:?} vacío", group.id);
            for instruction in &group.instructions {
                assert!(
                    seen.insert(instruction.name),
                    "repetida: {}",
                    instruction.name
                );
            }
        }
        let rv32 = INSTRUCTIONS
            .iter()
            .filter(|spec| spec.available_in(Base::Rv32))
            .count();
        assert_eq!(seen.len(), rv32);
        assert_eq!(rv32, 48);
    }

    #[test]
    fn groups_follow_the_display_order() {
        let ids: Vec<Group> = cheat_sheet().groups.iter().map(|group| group.id).collect();
        let without_rv64: Vec<Group> = Group::ALL
            .into_iter()
            .filter(|&group| group != Group::Rv64)
            .collect();
        assert_eq!(ids, without_rv64);
    }

    #[test]
    fn extension_m_is_only_in_its_groups() {
        for group in cheat_sheet().groups {
            let expect_m = matches!(group.id, Group::Multiply | Group::Divide);
            for instruction in group.instructions {
                assert_eq!(
                    instruction.extension == Extension::M,
                    expect_m,
                    "{}",
                    instruction.name
                );
            }
        }
    }

    #[test]
    fn tables_are_complete() {
        let sheet = cheat_sheet();
        assert_eq!(
            sheet.pseudo_instructions.len(),
            PSEUDO_INSTRUCTIONS
                .iter()
                .filter(|pseudo| pseudo.base == Base::Rv32)
                .count()
        );
        assert_eq!(sheet.directives.len(), DIRECTIVES.len());
        assert_eq!(sheet.syscalls.len(), SYSCALLS.len());
        assert_eq!(sheet.registers.len(), 32);
    }

    #[test]
    fn every_instruction_has_its_card() {
        for group in cheat_sheet().groups {
            for instruction in group.instructions {
                assert!(
                    instruction.example.starts_with(instruction.name),
                    "{}",
                    instruction.name
                );
                assert!(instruction.example_word.is_some(), "{}", instruction.name);
                assert!(!instruction.fields.is_empty(), "{}", instruction.name);
            }
        }
    }

    #[test]
    fn addi_card_shows_the_example_bits() {
        let sheet = cheat_sheet();
        let addi = sheet
            .groups
            .iter()
            .flat_map(|group| &group.instructions)
            .find(|instruction| instruction.name == "addi");
        let Some(addi) = addi else {
            panic!("falta addi");
        };
        assert_eq!(addi.example, "addi sp, sp, -16");
        // imm = -16 (0xff0), rs1 = rd = x2, funct3 = 0, opcode = OP-IMM.
        assert_eq!(addi.example_word, Some(0xff01_0113));
        let names: Vec<&str> = addi.fields.iter().map(|field| field.name).collect();
        assert_eq!(names, ["imm[11:0]", "rs1", "funct3", "rd", "opcode"]);
    }

    #[test]
    fn every_compressed_instruction_has_its_card() {
        let sheet = cheat_sheet();
        assert_eq!(sheet.compressed.len(), 27);
        for instruction in &sheet.compressed {
            assert!(
                instruction.example.starts_with(instruction.name),
                "{}",
                instruction.name
            );
            let Some(word) = instruction.example_word else {
                panic!("{}: el ejemplo no ensambla", instruction.name);
            };
            assert!(word <= 0xffff, "{}", instruction.name);
            // Los campos fijos de la ficha valen lo mismo en la palabra del ejemplo.
            for field in &instruction.fields {
                if let Some(value) = field.value {
                    let bits = (word >> field.low) & ((1 << field.width()) - 1);
                    assert_eq!(bits, value, "{} {}", instruction.name, field.name);
                }
            }
        }
    }

    #[test]
    fn c_addi_card_shows_the_expansion_and_its_bits() {
        let sheet = cheat_sheet();
        let Some(addi) = sheet
            .compressed
            .iter()
            .find(|instruction| instruction.name == "c.addi")
        else {
            panic!("falta c.addi");
        };
        assert_eq!(addi.syntax, "c.addi rd, nzimm");
        assert_eq!(addi.expansion, "addi rd, rd, nzimm");
        assert_eq!(addi.example, "c.addi a0, -1");
        // funct3 = 000, imm[5] = 1, rd = x10, imm[4:0] = 11111, op = 01.
        assert_eq!(addi.example_word, Some(0x157d));
    }
}
