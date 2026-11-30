//! Valores de los cables de la ruta de datos para una instrucción, sacados de lo que el hueco de
//! la vista ya sabe de ella. Así la interfaz dibuja qué entra en la ALU, qué sale del sumador de
//! saltos o por dónde va el siguiente `pc` sin tener que decidir nada del procesador.
//!
//! La ruta de datos que se describe es la de rvscope: la ALU calcula operaciones, direcciones
//! de memoria y el destino de `jalr`, y compara en los saltos condicionales; un sumador aparte
//! calcula `pc + inmediato` para `jal` y los saltos condicionales.

use rv_isa::Base;
use serde::Serialize;

use crate::exec::{AluOp, AluSource, BranchCond, Operation};
use crate::view::Slot;
use crate::xlen;

/// Primer operando de la ALU.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum AluInput {
    Register,
    Pc,
    /// Constante 0 (`lui` pasa el inmediato por la ALU sumándole 0).
    Zero,
}

/// Lo que hace la ALU: una operación o, en un salto condicional, la comparación.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(untagged)]
pub enum AluFunction {
    Arithmetic(AluOp),
    Compare(BranchCond),
}

/// Entradas y salida de la ALU. En una comparación, `out` vale 1 si el salto se toma.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct AluWires {
    pub function: AluFunction,
    pub a_source: AluInput,
    pub b_source: AluSource,
    #[serde(serialize_with = "crate::wide::value")]
    pub a: u64,
    #[serde(serialize_with = "crate::wide::value")]
    pub b: u64,
    #[serde(serialize_with = "crate::wide::value")]
    pub out: u64,
}

/// De dónde sale el siguiente `pc`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum PcSource {
    /// `pc + 4`, o `pc + 2` tras una comprimida.
    Sequential,
    /// Sumador de saltos, `pc + inmediato` (`jal` y saltos tomados).
    Target,
    /// Salida de la ALU con el bit bajo a 0 (`jalr`).
    Alu,
}

/// Cables de una instrucción decodificada. Los que dependen de la ejecución valen `None`
/// mientras la instrucción no ha pasado por la ALU (en IF e ID de los segmentados).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct Wires {
    /// Lo que suma el sumador de la búsqueda: 4, o 2 en una comprimida (ADR 0007).
    pub length: u32,
    /// `pc + length`: lo que sigue si no hay salto y el enlace de `jal`/`jalr`.
    #[serde(serialize_with = "crate::wide::value")]
    pub fallthrough: u64,
    /// Salida del generador de inmediatos; `None` si la instrucción no lleva inmediato.
    #[serde(serialize_with = "crate::wide::option")]
    pub immediate: Option<u64>,
    pub alu: Option<AluWires>,
    /// Salida del sumador de saltos, solo en `jal` y saltos condicionales.
    #[serde(serialize_with = "crate::wide::option")]
    pub target: Option<u64>,
    pub pc_source: Option<PcSource>,
}

impl Wires {
    /// Cables de lo que hay en `slot`; `None` si no hay palabra buscada (un fallo que viaja sin
    /// la instrucción). Recién buscada (IF) o sin decodificar solo se sabe `pc + length`: el
    /// sumador de la búsqueda trabaja con cualquier palabra. `base` da el ancho de los cables.
    pub fn of(slot: &Slot, base: Base) -> Option<Wires> {
        slot.word?;
        let pc = slot.pc;
        let length = slot.length;
        let wrap = |value: u64| xlen::truncate(base, value);
        let fallthrough = wrap(pc.wrapping_add(u64::from(length)));
        let (Some(instruction), Some(control)) = (slot.instruction, slot.control) else {
            return Some(Wires {
                length,
                fallthrough,
                immediate: None,
                alu: None,
                target: None,
                pc_source: None,
            });
        };
        let operation = control.operation;
        let imm = xlen::immediate(base, instruction.imm);
        let immediate = match operation {
            Operation::Alu(_, AluSource::Register)
            | Operation::Fence
            | Operation::Ecall
            | Operation::Ebreak => None,
            _ => Some(imm),
        };
        let executed = slot.next_pc.is_some();
        let rs1 = slot.rs1.map(|operand| operand.value);
        let rs2 = slot.rs2.map(|operand| operand.value);
        let alu = executed
            .then(|| alu_wires(operation, base, pc, imm, rs1, rs2))
            .flatten();
        let target = match operation {
            Operation::Jal | Operation::Branch(_) if executed => Some(wrap(pc.wrapping_add(imm))),
            _ => None,
        };
        let pc_source = executed.then(|| match operation {
            Operation::Jal => PcSource::Target,
            Operation::Jalr => PcSource::Alu,
            Operation::Branch(_) if alu.is_some_and(|alu| alu.out == 1) => PcSource::Target,
            _ => PcSource::Sequential,
        });
        Some(Wires {
            length,
            fallthrough,
            immediate,
            alu,
            target,
            pc_source,
        })
    }
}

fn alu_wires(
    operation: Operation,
    base: Base,
    pc: u64,
    imm: u64,
    rs1: Option<u64>,
    rs2: Option<u64>,
) -> Option<AluWires> {
    let arithmetic = |op: AluOp, a_source, a, b_source, b| AluWires {
        function: AluFunction::Arithmetic(op),
        a_source,
        b_source,
        a,
        b,
        out: op.apply(a, b, base),
    };
    let wires = match operation {
        Operation::Alu(op, AluSource::Register) => {
            arithmetic(op, AluInput::Register, rs1?, AluSource::Register, rs2?)
        }
        Operation::Alu(op, AluSource::Immediate) => {
            arithmetic(op, AluInput::Register, rs1?, AluSource::Immediate, imm)
        }
        Operation::Jalr | Operation::Load(_) | Operation::Store(_) => arithmetic(
            AluOp::Add,
            AluInput::Register,
            rs1?,
            AluSource::Immediate,
            imm,
        ),
        Operation::Lui => arithmetic(AluOp::Add, AluInput::Zero, 0, AluSource::Immediate, imm),
        Operation::Auipc => arithmetic(AluOp::Add, AluInput::Pc, pc, AluSource::Immediate, imm),
        Operation::Branch(cond) => {
            let (a, b) = (rs1?, rs2?);
            AluWires {
                function: AluFunction::Compare(cond),
                a_source: AluInput::Register,
                b_source: AluSource::Register,
                a,
                b,
                out: u64::from(cond.taken(a, b, base)),
            }
        }
        Operation::Jal | Operation::Fence | Operation::Ecall | Operation::Ebreak => return None,
    };
    Some(wires)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::processor::Trap;
    use crate::view::{Progress, SlotState, Stage};
    use rv_isa::{Instruction, Isa};

    fn slot(source: &str, stage: Stage, operands: [u64; 2], next_pc: u64) -> Slot {
        let instruction: Instruction = rv_asm::assemble(source).unwrap().listing[0].instruction;
        let progress = Progress {
            pc: 0x100,
            word: instruction.encode().unwrap(),
            instruction,
            compressed: None,
            operands,
            next_pc,
            result: None,
            address: None,
            data_access: None,
        };
        Slot::decoded(stage, SlotState::Active, progress, [None; 2])
    }

    #[test]
    fn register_operations_have_no_immediate() {
        let wires = Wires::of(
            &slot("sub a0, a1, a2", Stage::Single, [9, 4], 0x104),
            Base::Rv32,
        )
        .unwrap();
        assert_eq!(wires.immediate, None);
        let alu = wires.alu.unwrap();
        assert_eq!((alu.a, alu.b, alu.out), (9, 4, 5));
        assert_eq!(alu.function, AluFunction::Arithmetic(AluOp::Sub));
        assert_eq!(wires.pc_source, Some(PcSource::Sequential));
        assert_eq!(wires.target, None);
    }

    #[test]
    fn upper_immediates_go_through_the_alu() {
        let lui = Wires::of(&slot("lui a0, 2", Stage::Single, [0, 0], 0x104), Base::Rv32).unwrap();
        let alu = lui.alu.unwrap();
        assert_eq!((alu.a_source, alu.out), (AluInput::Zero, 0x2000));
        let auipc = Wires::of(
            &slot("auipc a0, 1", Stage::Single, [0, 0], 0x104),
            Base::Rv32,
        )
        .unwrap();
        let alu = auipc.alu.unwrap();
        assert_eq!(
            (alu.a_source, alu.a, alu.out),
            (AluInput::Pc, 0x100, 0x1100)
        );
    }

    #[test]
    fn branches_compare_in_the_alu_and_add_the_target_apart() {
        let taken = Wires::of(
            &slot("blt a0, a1, 8", Stage::Ex, [u64::from(u32::MAX), 1], 0x108),
            Base::Rv32,
        )
        .unwrap();
        let alu = taken.alu.unwrap();
        assert_eq!(alu.function, AluFunction::Compare(BranchCond::Lt));
        assert_eq!(alu.out, 1);
        assert_eq!(taken.target, Some(0x108));
        assert_eq!(taken.pc_source, Some(PcSource::Target));
        let not_taken = Wires::of(
            &slot("bltu a0, a1, 8", Stage::Ex, [u64::from(u32::MAX), 1], 0x104),
            Base::Rv32,
        )
        .unwrap();
        assert_eq!(not_taken.alu.unwrap().out, 0);
        assert_eq!(not_taken.pc_source, Some(PcSource::Sequential));
    }

    #[test]
    fn jumps_pick_their_next_pc() {
        let jal = Wires::of(
            &slot("jal ra, 16", Stage::Single, [0, 0], 0x110),
            Base::Rv32,
        )
        .unwrap();
        assert_eq!((jal.alu, jal.target), (None, Some(0x110)));
        assert_eq!(jal.pc_source, Some(PcSource::Target));
        assert_eq!((jal.length, jal.fallthrough), (4, 0x104));
        let jalr = Wires::of(
            &slot("jalr ra, 3(a0)", Stage::Single, [0x200, 0], 0x204),
            Base::Rv32,
        )
        .unwrap();
        assert_eq!(jalr.alu.unwrap().out, 0x203);
        assert_eq!(jalr.pc_source, Some(PcSource::Alu));
    }

    #[test]
    fn before_execution_only_the_immediate_is_known() {
        let wires = Wires::of(
            &slot("addi a0, a1, -1", Stage::Id, [5, 0], 0x104),
            Base::Rv32,
        )
        .unwrap();
        assert_eq!(wires.immediate, Some(u64::from(u32::MAX)));
        assert_eq!((wires.alu, wires.pc_source), (None, None));
    }

    #[test]
    fn a_fetched_word_only_knows_its_next_pc() {
        let word = rv_asm::assemble("add a0, a1, a2").unwrap().listing[0]
            .instruction
            .encode()
            .unwrap();
        for word in [word, 0] {
            let wires = Wires::of(
                &Slot::fetched(0x100, word, Isa::RV32IM, SlotState::Active),
                Base::Rv32,
            )
            .unwrap();
            assert_eq!((wires.length, wires.fallthrough), (4, 0x104));
            assert_eq!(
                (wires.immediate, wires.alu, wires.target),
                (None, None, None)
            );
            assert_eq!(wires.pc_source, None);
        }
        let fault = Slot::fault(0x100, Trap::Breakpoint, SlotState::Active);
        assert_eq!(Wires::of(&fault, Base::Rv32), None);
    }

    #[test]
    fn compressed_instructions_add_two() {
        let program =
            rv_asm::assemble_with_isa("c.addi a0, 1", rv_asm::Layout::default(), Isa::RV32IMC)
                .unwrap();
        let entry = &program.listing[0];
        let progress = Progress {
            pc: 0x100,
            word: entry.word,
            instruction: entry.instruction,
            compressed: entry.compressed,
            operands: [5, 0],
            next_pc: 0x102,
            result: Some(6),
            address: None,
            data_access: None,
        };
        let decoded = Slot::decoded(Stage::Single, SlotState::Active, progress, [None; 2]);
        let wires = Wires::of(&decoded, Base::Rv32).unwrap();
        assert_eq!((wires.length, wires.fallthrough), (2, 0x102));
        assert_eq!(wires.alu.unwrap().out, 6);
        // En IF, con C, cuenta lo leído: la comprimida y también una media palabra ilegal.
        for word in [entry.word, 0] {
            let fetched = Slot::fetched(0x100, word, Isa::RV32IMC, SlotState::Active);
            let wires = Wires::of(&fetched, Base::Rv32).unwrap();
            assert_eq!((wires.length, wires.fallthrough), (2, 0x102));
        }
        let full = Slot::fetched(0x100, 0x0000_0013, Isa::RV32IMC, SlotState::Active);
        assert_eq!(Wires::of(&full, Base::Rv32).unwrap().fallthrough, 0x104);
    }

    #[test]
    fn rv64_wires_carry_the_whole_register() {
        let program =
            rv_asm::assemble_with_isa("addiw a0, a1, -1", rv_asm::Layout::default(), Isa::RV64IM)
                .unwrap();
        let entry = &program.listing[0];
        let progress = Progress {
            pc: 0x100,
            word: entry.word,
            instruction: entry.instruction,
            compressed: None,
            operands: [0x1_0000_0000, 0],
            next_pc: 0x104,
            result: None,
            address: None,
            data_access: None,
        };
        let decoded = Slot::decoded(Stage::Single, SlotState::Active, progress, [None; 2]);
        let wires = Wires::of(&decoded, Base::Rv64).unwrap();
        assert_eq!(wires.immediate, Some(u64::MAX));
        let alu = wires.alu.unwrap();
        assert_eq!(alu.function, AluFunction::Arithmetic(AluOp::Addw));
        assert_eq!((alu.a, alu.b, alu.out), (0x1_0000_0000, u64::MAX, u64::MAX));
    }

    #[test]
    fn system_instructions_use_no_alu() {
        let wires = Wires::of(&slot("ecall", Stage::Single, [0, 0], 0x104), Base::Rv32).unwrap();
        assert_eq!((wires.immediate, wires.alu), (None, None));
        assert_eq!(wires.pc_source, Some(PcSource::Sequential));
    }
}
