//! Semántica de RV32IM y RV64IM sin estado: qué hace cada instrucción con sus operandos. La
//! comparten todos los modelos de procesador, así que el resultado de una operación no puede
//! divergir entre ellos; lo único que cambia de un modelo a otro es cuándo se calcula.

use rv_isa::{Base, CompressedInstruction, DecodeError, Instruction, Isa, Mnemonic, is_compressed};
use serde::Serialize;

use crate::memory::{AccessKind, Memory, Width};
use crate::processor::{DataAccess, Trap};
use crate::xlen;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum AluOp {
    Add,
    Sub,
    Sll,
    Slt,
    Sltu,
    Xor,
    Srl,
    Sra,
    Or,
    And,
    Mul,
    Mulh,
    Mulhsu,
    Mulhu,
    Div,
    Divu,
    Rem,
    Remu,
    /// Las `*w` de RV64: operan con los 32 bits bajos y extienden el signo del resultado.
    Addw,
    Subw,
    Sllw,
    Srlw,
    Sraw,
    Mulw,
    Divw,
    Divuw,
    Remw,
    Remuw,
}

impl AluOp {
    /// Resultado exacto según la especificación en el ancho de `base`: aritmética modular,
    /// desplazamientos con los 5 (RV32 y `*w`) o 6 (RV64) bits bajos de `b` y los casos de
    /// división por cero y desbordamiento sin excepción. En RV32 los operandos se leen en sus 32
    /// bits bajos y el resultado vuelve en ellos.
    pub fn apply(self, a: u64, b: u64, base: Base) -> u64 {
        if self.is_word() {
            return xlen::sign_extend_word(base, self.apply32(a as u32, b as u32));
        }
        match base {
            Base::Rv32 => u64::from(self.apply32(a as u32, b as u32)),
            Base::Rv64 => self.apply64(a, b),
        }
    }

    /// Si es una de las `*w` de RV64.
    pub fn is_word(self) -> bool {
        matches!(
            self,
            AluOp::Addw
                | AluOp::Subw
                | AluOp::Sllw
                | AluOp::Srlw
                | AluOp::Sraw
                | AluOp::Mulw
                | AluOp::Divw
                | AluOp::Divuw
                | AluOp::Remw
                | AluOp::Remuw
        )
    }

    /// La operación en 32 bits; una `*w` hace aquí lo mismo que su pareja de RV32.
    fn apply32(self, a: u32, b: u32) -> u32 {
        let (sa, sb) = (a as i32, b as i32);
        let shamt = b & 0x1f;
        match self {
            AluOp::Add | AluOp::Addw => a.wrapping_add(b),
            AluOp::Sub | AluOp::Subw => a.wrapping_sub(b),
            AluOp::Sll | AluOp::Sllw => a << shamt,
            AluOp::Slt => u32::from(sa < sb),
            AluOp::Sltu => u32::from(a < b),
            AluOp::Xor => a ^ b,
            AluOp::Srl | AluOp::Srlw => a >> shamt,
            AluOp::Sra | AluOp::Sraw => (sa >> shamt) as u32,
            AluOp::Or => a | b,
            AluOp::And => a & b,
            AluOp::Mul | AluOp::Mulw => a.wrapping_mul(b),
            AluOp::Mulh => ((i64::from(sa) * i64::from(sb)) >> 32) as u32,
            // -2^31 · (2^32 - 1) cabe en i64, así que el producto mixto no desborda.
            AluOp::Mulhsu => ((i64::from(sa) * i64::from(b)) >> 32) as u32,
            AluOp::Mulhu => ((u64::from(a) * u64::from(b)) >> 32) as u32,
            AluOp::Div | AluOp::Divw => {
                if b == 0 {
                    u32::MAX
                } else {
                    // i32::MIN / -1 desborda: la especificación pide devolver el dividendo.
                    sa.wrapping_div(sb) as u32
                }
            }
            AluOp::Divu | AluOp::Divuw => a.checked_div(b).unwrap_or(u32::MAX),
            AluOp::Rem | AluOp::Remw => {
                if b == 0 {
                    a
                } else {
                    sa.wrapping_rem(sb) as u32
                }
            }
            AluOp::Remu | AluOp::Remuw => a.checked_rem(b).unwrap_or(a),
        }
    }

    fn apply64(self, a: u64, b: u64) -> u64 {
        let (sa, sb) = (a as i64, b as i64);
        let shamt = (b & 0x3f) as u32;
        match self {
            AluOp::Add => a.wrapping_add(b),
            AluOp::Sub => a.wrapping_sub(b),
            AluOp::Sll => a << shamt,
            AluOp::Slt => u64::from(sa < sb),
            AluOp::Sltu => u64::from(a < b),
            AluOp::Xor => a ^ b,
            AluOp::Srl => a >> shamt,
            AluOp::Sra => (sa >> shamt) as u64,
            AluOp::Or => a | b,
            AluOp::And => a & b,
            AluOp::Mul => a.wrapping_mul(b),
            AluOp::Mulh => ((i128::from(sa) * i128::from(sb)) >> 64) as u64,
            // -2^63 · (2^64 - 1) cabe en i128: tampoco aquí desborda el producto mixto.
            AluOp::Mulhsu => ((i128::from(sa) * i128::from(b)) >> 64) as u64,
            AluOp::Mulhu => ((u128::from(a) * u128::from(b)) >> 64) as u64,
            AluOp::Div => {
                if b == 0 {
                    u64::MAX
                } else {
                    sa.wrapping_div(sb) as u64
                }
            }
            AluOp::Divu => a.checked_div(b).unwrap_or(u64::MAX),
            AluOp::Rem => {
                if b == 0 {
                    a
                } else {
                    sa.wrapping_rem(sb) as u64
                }
            }
            AluOp::Remu => a.checked_rem(b).unwrap_or(a),
            AluOp::Addw
            | AluOp::Subw
            | AluOp::Sllw
            | AluOp::Srlw
            | AluOp::Sraw
            | AluOp::Mulw
            | AluOp::Divw
            | AluOp::Divuw
            | AluOp::Remw
            | AluOp::Remuw => xlen::sign_extend_word(Base::Rv64, self.apply32(a as u32, b as u32)),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum BranchCond {
    Eq,
    Ne,
    Lt,
    Ge,
    Ltu,
    Geu,
}

impl BranchCond {
    /// Compara en el ancho de `base`: en RV32 el signo es el del bit 31.
    pub fn taken(self, a: u64, b: u64, base: Base) -> bool {
        let (sa, sb) = (xlen::signed(base, a), xlen::signed(base, b));
        match self {
            BranchCond::Eq => a == b,
            BranchCond::Ne => a != b,
            BranchCond::Lt => sa < sb,
            BranchCond::Ge => sa >= sb,
            BranchCond::Ltu => a < b,
            BranchCond::Geu => a >= b,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct LoadOp {
    pub width: Width,
    pub signed: bool,
}

impl LoadOp {
    /// Extiende al ancho de `base` el valor que devuelve la memoria (que llega extendido con
    /// ceros). `lw` extiende el signo en RV64 y `lwu` no; en RV32 las dos dan la palabra.
    pub fn extend(self, raw: u64, base: Base) -> u64 {
        let value = match (self.width, self.signed) {
            (Width::Byte, true) => raw as u8 as i8 as i64 as u64,
            (Width::Half, true) => raw as u16 as i16 as i64 as u64,
            (Width::Word, true) => raw as u32 as i32 as i64 as u64,
            (Width::Byte, false) => raw & 0xff,
            (Width::Half, false) => raw & 0xffff,
            (Width::Word, false) => raw & 0xffff_ffff,
            (Width::Double, _) => raw,
        };
        xlen::truncate(base, value)
    }
}

/// Segundo operando de la ALU: registro `rs2` o inmediato de la instrucción.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum AluSource {
    Register,
    Immediate,
}

/// Qué hace una instrucción, ya clasificada: es lo que decide la unidad de control.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Operation {
    Alu(AluOp, AluSource),
    Lui,
    Auipc,
    Jal,
    Jalr,
    Branch(BranchCond),
    Load(LoadOp),
    Store(Width),
    Fence,
    Ecall,
    Ebreak,
}

impl Operation {
    pub fn of(mnemonic: Mnemonic) -> Operation {
        use AluOp as A;
        use AluSource::{Immediate as Imm, Register as Reg};
        use Mnemonic as M;
        use Operation as O;
        let load = |width, signed| O::Load(LoadOp { width, signed });
        match mnemonic {
            M::Lui => O::Lui,
            M::Auipc => O::Auipc,
            M::Jal => O::Jal,
            M::Jalr => O::Jalr,
            M::Beq => O::Branch(BranchCond::Eq),
            M::Bne => O::Branch(BranchCond::Ne),
            M::Blt => O::Branch(BranchCond::Lt),
            M::Bge => O::Branch(BranchCond::Ge),
            M::Bltu => O::Branch(BranchCond::Ltu),
            M::Bgeu => O::Branch(BranchCond::Geu),
            M::Lb => load(Width::Byte, true),
            M::Lh => load(Width::Half, true),
            M::Lw => load(Width::Word, true),
            M::Lbu => load(Width::Byte, false),
            M::Lhu => load(Width::Half, false),
            M::Sb => O::Store(Width::Byte),
            M::Sh => O::Store(Width::Half),
            M::Sw => O::Store(Width::Word),
            M::Addi => O::Alu(A::Add, Imm),
            M::Slti => O::Alu(A::Slt, Imm),
            M::Sltiu => O::Alu(A::Sltu, Imm),
            M::Xori => O::Alu(A::Xor, Imm),
            M::Ori => O::Alu(A::Or, Imm),
            M::Andi => O::Alu(A::And, Imm),
            M::Slli => O::Alu(A::Sll, Imm),
            M::Srli => O::Alu(A::Srl, Imm),
            M::Srai => O::Alu(A::Sra, Imm),
            M::Add => O::Alu(A::Add, Reg),
            M::Sub => O::Alu(A::Sub, Reg),
            M::Sll => O::Alu(A::Sll, Reg),
            M::Slt => O::Alu(A::Slt, Reg),
            M::Sltu => O::Alu(A::Sltu, Reg),
            M::Xor => O::Alu(A::Xor, Reg),
            M::Srl => O::Alu(A::Srl, Reg),
            M::Sra => O::Alu(A::Sra, Reg),
            M::Or => O::Alu(A::Or, Reg),
            M::And => O::Alu(A::And, Reg),
            M::Fence => O::Fence,
            M::Ecall => O::Ecall,
            M::Ebreak => O::Ebreak,
            M::Mul => O::Alu(A::Mul, Reg),
            M::Mulh => O::Alu(A::Mulh, Reg),
            M::Mulhsu => O::Alu(A::Mulhsu, Reg),
            M::Mulhu => O::Alu(A::Mulhu, Reg),
            M::Div => O::Alu(A::Div, Reg),
            M::Divu => O::Alu(A::Divu, Reg),
            M::Rem => O::Alu(A::Rem, Reg),
            M::Remu => O::Alu(A::Remu, Reg),
            M::Lwu => load(Width::Word, false),
            M::Ld => load(Width::Double, true),
            M::Sd => O::Store(Width::Double),
            M::Addiw => O::Alu(A::Addw, Imm),
            M::Slliw => O::Alu(A::Sllw, Imm),
            M::Srliw => O::Alu(A::Srlw, Imm),
            M::Sraiw => O::Alu(A::Sraw, Imm),
            M::Addw => O::Alu(A::Addw, Reg),
            M::Subw => O::Alu(A::Subw, Reg),
            M::Sllw => O::Alu(A::Sllw, Reg),
            M::Srlw => O::Alu(A::Srlw, Reg),
            M::Sraw => O::Alu(A::Sraw, Reg),
            M::Mulw => O::Alu(A::Mulw, Reg),
            M::Divw => O::Alu(A::Divw, Reg),
            M::Divuw => O::Alu(A::Divuw, Reg),
            M::Remw => O::Alu(A::Remw, Reg),
            M::Remuw => O::Alu(A::Remuw, Reg),
        }
    }
}

/// Instrucción decodificada lista para ejecutar. Una comprimida se ejecuta como su expansión
/// (ADR 0007): solo cambia cuánto avanza el `pc` y lo que se enseña.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct Decoded {
    pub instruction: Instruction,
    pub compressed: Option<CompressedInstruction>,
}

impl Decoded {
    /// Decodifica lo que devuelve `Memory::fetch_instruction` con la misma ISA. Sin C, una
    /// palabra con los dos bits bajos distintos de `11` es ilegal, como hasta ahora; las
    /// instrucciones de una base que no es la de la ISA también.
    pub fn decode(word: u32, isa: Isa) -> Result<Decoded, DecodeError> {
        let half = word as u16;
        if isa.compressed && is_compressed(half) {
            let compressed = CompressedInstruction::decode_for(half, isa.base)?;
            return Ok(Decoded {
                instruction: compressed.expand(),
                compressed: Some(compressed),
            });
        }
        Ok(Decoded {
            instruction: Instruction::decode_for(word, isa.base)?,
            compressed: None,
        })
    }

    /// Bytes que ocupa: 2 si es comprimida y 4 si no.
    pub fn length(&self) -> u32 {
        if self.compressed.is_some() { 2 } else { 4 }
    }
}

/// Dónde está la instrucción que se ejecuta: su dirección, cuántos bytes ocupa (el enlace y el
/// `pc` siguiente son `pc + length`), el alineamiento que la ISA pide a los destinos de salto y
/// la base, que da el ancho de los cálculos.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Placement {
    pub pc: u64,
    pub length: u32,
    pub alignment: u32,
    pub base: Base,
}

impl Placement {
    pub fn of(pc: u64, decoded: &Decoded, isa: Isa) -> Placement {
        Placement {
            pc,
            length: decoded.length(),
            alignment: isa.instruction_alignment(),
            base: isa.base,
        }
    }
}

/// Lo que sale de la etapa de ejecución: siguiente `pc`, resultado de la ALU (o el enlace de
/// `jal`/`jalr`) y, en cargas y almacenamientos, la dirección efectiva.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct Execution {
    #[serde(serialize_with = "crate::wide::value")]
    pub next_pc: u64,
    #[serde(serialize_with = "crate::wide::option")]
    pub result: Option<u64>,
    #[serde(serialize_with = "crate::wide::option")]
    pub address: Option<u64>,
}

/// Etapa de ejecución con los operandos ya leídos: lo que hace la ALU y dónde sigue el
/// programa. No toca la memoria ni los registros.
pub fn execute(
    operation: Operation,
    instruction: &Instruction,
    placement: Placement,
    rs1: u64,
    rs2: u64,
) -> Result<Execution, Trap> {
    let Placement {
        pc, length, base, ..
    } = placement;
    let wrap = |value: u64| xlen::truncate(base, value);
    let jump_target = |target: u64| jump_target(target, placement.alignment);
    let imm = xlen::immediate(base, instruction.imm);
    let link = wrap(pc.wrapping_add(u64::from(length)));
    let mut execution = Execution {
        next_pc: link,
        result: None,
        address: None,
    };
    match operation {
        Operation::Alu(op, source) => {
            let operand = match source {
                AluSource::Register => rs2,
                AluSource::Immediate => imm,
            };
            execution.result = Some(op.apply(rs1, operand, base));
        }
        Operation::Lui => execution.result = Some(imm),
        Operation::Auipc => execution.result = Some(wrap(pc.wrapping_add(imm))),
        Operation::Jal => {
            execution.next_pc = jump_target(wrap(pc.wrapping_add(imm)))?;
            execution.result = Some(link);
        }
        Operation::Jalr => {
            execution.next_pc = jump_target(wrap(rs1.wrapping_add(imm)) & !1)?;
            execution.result = Some(link);
        }
        Operation::Branch(cond) => {
            if cond.taken(rs1, rs2, base) {
                execution.next_pc = jump_target(wrap(pc.wrapping_add(imm)))?;
            }
        }
        Operation::Load(_) | Operation::Store(_) => {
            execution.address = Some(wrap(rs1.wrapping_add(imm)));
        }
        // Con un solo hilo y sin cachés todavía, `fence` no tiene nada que ordenar; `ecall` y
        // `ebreak` los atiende cada modelo en su punto de retirada.
        Operation::Fence | Operation::Ecall | Operation::Ebreak => {}
    }
    Ok(execution)
}

/// Etapa de memoria: hace la carga o el almacenamiento de `operation` en `address`. Devuelve
/// el valor cargado ya extendido (para escribirlo en `rd`) y el acceso, para la interfaz. Si
/// falla, la memoria queda intacta.
pub fn access_memory(
    memory: &mut Memory,
    operation: Operation,
    address: u64,
    rs2: u64,
) -> Result<(Option<u64>, Option<DataAccess>), Trap> {
    match operation {
        Operation::Load(load) => {
            let value = load.extend(memory.load(address, load.width)?, memory.base());
            let access = DataAccess {
                kind: AccessKind::Load,
                address,
                width: load.width,
                value,
            };
            Ok((Some(value), Some(access)))
        }
        Operation::Store(width) => {
            memory.store(address, width, rs2)?;
            let access = DataAccess {
                kind: AccessKind::Store,
                address,
                width,
                value: rs2,
            };
            Ok((None, Some(access)))
        }
        _ => Ok((None, None)),
    }
}

/// Sin la extensión C, saltar a una dirección que no es múltiplo de 4 es una excepción de la
/// propia instrucción de salto, no de la búsqueda siguiente. Con C basta con que sea par, y eso
/// ya lo garantizan los inmediatos de los saltos y el bit que limpia `jalr`.
fn jump_target(target: u64, alignment: u32) -> Result<u64, Trap> {
    if target % u64::from(alignment) == 0 {
        Ok(target)
    } else {
        Err(Trap::MisalignedTarget { target })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use rv_isa::{INSTRUCTIONS, Reg};

    const MIN: u32 = i32::MIN as u32;
    const NEG1: u32 = u32::MAX;

    /// La operación en RV32, comprobando de paso que el resultado no se sale de 32 bits.
    fn alu(op: AluOp, a: u32, b: u32) -> u32 {
        let result = op.apply(u64::from(a), u64::from(b), Base::Rv32);
        assert!(result <= u64::from(u32::MAX), "{op:?} {a:#x} {b:#x}");
        result as u32
    }

    fn alu64(op: AluOp, a: u64, b: u64) -> u64 {
        op.apply(a, b, Base::Rv64)
    }

    fn taken(cond: BranchCond, a: u32, b: u32) -> bool {
        cond.taken(u64::from(a), u64::from(b), Base::Rv32)
    }

    #[test]
    fn arithmetic_wraps_and_shifts_are_masked() {
        assert_eq!(alu(AluOp::Add, u32::MAX, 1), 0);
        assert_eq!(alu(AluOp::Sub, 0, 1), u32::MAX);
        assert_eq!(alu(AluOp::Sll, 1, 33), 2);
        assert_eq!(alu(AluOp::Srl, MIN, 31), 1);
        assert_eq!(alu(AluOp::Sra, MIN, 31), NEG1);
        assert_eq!(alu(AluOp::Sra, MIN, 0x20), MIN);
    }

    #[test]
    fn comparisons_distinguish_signed_and_unsigned() {
        assert_eq!(alu(AluOp::Slt, NEG1, 1), 1);
        assert_eq!(alu(AluOp::Sltu, NEG1, 1), 0);
        assert!(taken(BranchCond::Lt, NEG1, 0));
        assert!(!taken(BranchCond::Ltu, NEG1, 0));
        assert!(taken(BranchCond::Geu, NEG1, 0));
        assert!(taken(BranchCond::Ge, 5, 5));
        assert!(taken(BranchCond::Ne, 1, 2) && !taken(BranchCond::Eq, 1, 2));
    }

    #[test]
    fn multiplication_high_halves() {
        assert_eq!(alu(AluOp::Mul, 0x1_0001, 0x1_0001), 0x2_0001);
        assert_eq!(alu(AluOp::Mulh, NEG1, NEG1), 0);
        assert_eq!(alu(AluOp::Mulhu, NEG1, NEG1), 0xffff_fffe);
        assert_eq!(alu(AluOp::Mulhsu, NEG1, NEG1), NEG1);
        assert_eq!(alu(AluOp::Mulh, MIN, MIN), 0x4000_0000);
        assert_eq!(alu(AluOp::Mulhsu, MIN, NEG1), 0x8000_0000);
    }

    #[test]
    fn division_corner_cases_follow_the_specification() {
        assert_eq!(alu(AluOp::Div, 7, 0), NEG1);
        assert_eq!(alu(AluOp::Divu, 7, 0), u32::MAX);
        assert_eq!(alu(AluOp::Rem, 7, 0), 7);
        assert_eq!(alu(AluOp::Remu, 7, 0), 7);
        assert_eq!(alu(AluOp::Div, MIN, NEG1), MIN);
        assert_eq!(alu(AluOp::Rem, MIN, NEG1), 0);
        assert_eq!(alu(AluOp::Div, -7i32 as u32, 2), -3i32 as u32);
        assert_eq!(alu(AluOp::Rem, -7i32 as u32, 2), NEG1);
        assert_eq!(alu(AluOp::Divu, -7i32 as u32, 2), 0x7fff_fffc);
    }

    #[test]
    fn rv64_works_on_the_whole_register() {
        const MIN64: u64 = i64::MIN as u64;
        assert_eq!(alu64(AluOp::Add, u64::from(u32::MAX), 1), 0x1_0000_0000);
        assert_eq!(alu64(AluOp::Sll, 1, 63), MIN64);
        assert_eq!(alu64(AluOp::Sll, 1, 64), 1);
        assert_eq!(alu64(AluOp::Sra, MIN64, 63), u64::MAX);
        assert_eq!(alu64(AluOp::Srl, MIN64, 63), 1);
        assert_eq!(alu64(AluOp::Slt, u64::MAX, 0), 1);
        assert_eq!(alu64(AluOp::Slt, 0xffff_ffff, 0), 0);
        assert_eq!(alu64(AluOp::Mulhu, u64::MAX, u64::MAX), u64::MAX - 1);
        assert_eq!(alu64(AluOp::Mulh, MIN64, MIN64), 1 << 62);
        assert_eq!(alu64(AluOp::Mulhsu, u64::MAX, u64::MAX), u64::MAX);
        assert_eq!(alu64(AluOp::Div, MIN64, u64::MAX), MIN64);
        assert_eq!(alu64(AluOp::Rem, MIN64, u64::MAX), 0);
        assert_eq!(alu64(AluOp::Divu, 5, 0), u64::MAX);
        assert_eq!(alu64(AluOp::Rem, 5, 0), 5);
        assert!(BranchCond::Lt.taken(u64::MAX, 0, Base::Rv64));
        assert!(!BranchCond::Lt.taken(0xffff_ffff, 0, Base::Rv64));
    }

    #[test]
    fn word_operations_sign_extend_their_32_bit_result() {
        const NEG: u64 = u64::MAX;
        assert_eq!(alu64(AluOp::Addw, 0x7fff_ffff, 1), 0xffff_ffff_8000_0000);
        assert_eq!(alu64(AluOp::Addw, 0x1_0000_0001, 0x1_0000_0001), 2);
        assert_eq!(alu64(AluOp::Subw, 0, 1), NEG);
        assert_eq!(alu64(AluOp::Sllw, 1, 31), 0xffff_ffff_8000_0000);
        assert_eq!(alu64(AluOp::Sllw, 1, 32), 1);
        assert_eq!(alu64(AluOp::Srlw, 0xffff_ffff_8000_0000, 31), 1);
        assert_eq!(
            alu64(AluOp::Srlw, 0xffff_ffff_8000_0000, 0),
            0xffff_ffff_8000_0000
        );
        assert_eq!(alu64(AluOp::Sraw, 0x8000_0000, 4), 0xffff_ffff_f800_0000);
        assert_eq!(alu64(AluOp::Mulw, 0x1_0000_0003, 0xffff_ffff), NEG - 2);
        assert_eq!(alu64(AluOp::Divw, 7, 0), NEG);
        assert_eq!(alu64(AluOp::Divuw, 7, 0), NEG);
        assert_eq!(
            alu64(AluOp::Divw, 0x8000_0000, 0xffff_ffff),
            0xffff_ffff_8000_0000
        );
        assert_eq!(alu64(AluOp::Remw, 0x8000_0000, 0xffff_ffff), 0);
        assert_eq!(alu64(AluOp::Remuw, 0x1_8000_0007, 0), 0xffff_ffff_8000_0007);
        assert_eq!(alu64(AluOp::Divuw, 0xffff_fffe, 1), NEG - 1);
    }

    #[test]
    fn loads_extend_by_width_sign_and_base() {
        let load = |width, signed| LoadOp { width, signed };
        let lb = load(Width::Byte, true);
        let lh = load(Width::Half, true);
        let lhu = load(Width::Half, false);
        let lw = load(Width::Word, true);
        let lwu = load(Width::Word, false);
        let ld = load(Width::Double, true);
        assert_eq!(lb.extend(0x80, Base::Rv32), 0xffff_ff80);
        assert_eq!(lb.extend(0x7f, Base::Rv32), 0x7f);
        assert_eq!(lh.extend(0x8000, Base::Rv32), 0xffff_8000);
        assert_eq!(lhu.extend(0x8000, Base::Rv32), 0x8000);
        assert_eq!(lw.extend(0x8000_0000, Base::Rv32), 0x8000_0000);
        assert_eq!(lb.extend(0x80, Base::Rv64), 0xffff_ffff_ffff_ff80);
        assert_eq!(lw.extend(0x8000_0000, Base::Rv64), 0xffff_ffff_8000_0000);
        assert_eq!(lwu.extend(0x8000_0000, Base::Rv64), 0x8000_0000);
        assert_eq!(ld.extend(u64::MAX, Base::Rv64), u64::MAX);
    }

    #[test]
    fn rv64_instructions_run_as_their_operations() {
        assert_eq!(
            Operation::of(Mnemonic::Ld),
            Operation::Load(LoadOp {
                width: Width::Double,
                signed: true
            })
        );
        assert_eq!(Operation::of(Mnemonic::Sd), Operation::Store(Width::Double));
        assert_eq!(
            Operation::of(Mnemonic::Sraiw),
            Operation::Alu(AluOp::Sraw, AluSource::Immediate)
        );
        // `ld a0, 8(sp)`: se decodifica en RV64 y es ilegal en RV32, con o sin C.
        assert!(Decoded::decode(0x0081_3503, Isa::RV64IM).is_ok());
        assert_eq!(
            Decoded::decode(0x0081_3503, Isa::RV32IMC),
            Err(DecodeError::Illegal(0x0081_3503))
        );
        // 0x2505 es `c.jal` en RV32 y `c.addiw a0, 1` en RV64.
        let rv64 = Decoded::decode(0x2505, Isa::RV64IMC).unwrap();
        assert_eq!(rv64.instruction.mnemonic, Mnemonic::Addiw);
        let rv32 = Decoded::decode(0x2505, Isa::RV32IMC).unwrap();
        assert_eq!(rv32.instruction.mnemonic, Mnemonic::Jal);
    }

    #[test]
    fn rv64_addresses_and_links_use_the_whole_register() {
        let placement = Placement {
            pc: 0x10,
            length: 4,
            alignment: 4,
            base: Base::Rv64,
        };
        let ld = Instruction::new(Mnemonic::Ld, Reg::A0, Reg::A1, Reg::ZERO, -8);
        let operation = Operation::of(ld.mnemonic);
        let executed = execute(operation, &ld, placement, 0xffff_ffff_ffff_0008, 0).unwrap();
        assert_eq!(executed.address, Some(0xffff_ffff_ffff_0000));
        let lui = Instruction::new(Mnemonic::Lui, Reg::A0, Reg::ZERO, Reg::ZERO, -0x1000);
        let executed = execute(Operation::Lui, &lui, placement, 0, 0).unwrap();
        assert_eq!(executed.result, Some(0xffff_ffff_ffff_f000));
        let rv32 = Placement {
            base: Base::Rv32,
            ..placement
        };
        let executed = execute(Operation::Lui, &lui, rv32, 0, 0).unwrap();
        assert_eq!(executed.result, Some(0xffff_f000));
        let jalr = Instruction::new(Mnemonic::Jalr, Reg::RA, Reg::A0, Reg::ZERO, 3);
        let compressed = Placement {
            alignment: 2,
            ..placement
        };
        let executed = execute(Operation::Jalr, &jalr, compressed, 0x1_0000_0000, 0).unwrap();
        assert_eq!(
            (executed.next_pc, executed.result),
            (0x1_0000_0002, Some(0x14))
        );
    }

    #[test]
    fn immediate_operations_use_the_immediate_source() {
        for spec in &INSTRUCTIONS {
            if let Operation::Alu(_, source) = Operation::of(spec.mnemonic) {
                let expected = if spec.format == rv_isa::Format::R {
                    AluSource::Register
                } else {
                    AluSource::Immediate
                };
                assert_eq!(source, expected, "{}", spec.name);
            }
        }
    }
}
