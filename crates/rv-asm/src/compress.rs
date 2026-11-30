//! Comprimidas de la extensión C escritas con su nombre (`c.addi`, `c.lw`…), con la sintaxis de
//! gas. El ensamblador nunca comprime por su cuenta (ADR 0007): solo llegan aquí las sentencias
//! que el usuario escribió como comprimidas.

use rv_isa::{Base, CMnemonic, COperands, CompressedInstruction, CompressedSpec, EncodeError, Reg};

use crate::error::{LineError, LineResult, Span};
use crate::eval::Context;
use crate::parser::{Expr, Operand, OperandKind, Statement};

/// Comprimida lista para codificar, con los tramos a los que culpar de cada error.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct CompressedEmitted {
    pub instruction: CompressedInstruction,
    /// Tramo de cada registro escrito, para señalar el que no cabe en la forma comprimida.
    registers: [Option<(Reg, Span)>; 3],
    immediate: Span,
    statement: Span,
}

impl CompressedEmitted {
    /// Media palabra de la instrucción en `base`, o el error en el operando que lo provoca.
    pub fn encode(&self, base: Base) -> LineResult<u16> {
        self.instruction.encode_for(base).map_err(|error| {
            let span = match &error {
                EncodeError::RegisterNotCompressible { register, .. }
                | EncodeError::RegisterNotAllowed { register, .. } => self
                    .registers
                    .iter()
                    .flatten()
                    .find(|(reg, _)| reg.abi_name() == *register)
                    .map_or(self.statement, |(_, span)| *span),
                EncodeError::TiedRegisters { .. } => self.statement,
                _ => self.immediate,
            };
            LineError::new(span, error.to_string())
        })
    }
}

fn reg(operand: &Operand) -> LineResult<Reg> {
    match &operand.kind {
        OperandKind::Register(reg) => Ok(*reg),
        _ => Err(LineError::new(operand.span, "se esperaba un registro")),
    }
}

fn expr(operand: &Operand) -> LineResult<&Expr> {
    match &operand.kind {
        OperandKind::Expr(expr) => Ok(expr),
        OperandKind::Register(_) => Err(LineError::new(
            operand.span,
            "se esperaba un valor o una etiqueta, no un registro",
        )),
        _ => Err(LineError::new(
            operand.span,
            "se esperaba un valor o una etiqueta",
        )),
    }
}

fn sp(name: &str, reg: Reg, span: Span) -> LineResult<()> {
    if reg == Reg::SP {
        Ok(())
    } else {
        Err(LineError::new(
            span,
            format!("{name} solo trabaja con sp, no con {}", reg.abi_name()),
        ))
    }
}

/// Inmediato de `c.lui` como lo escribe gas: los 20 bits altos (`0x1f`, `0xfffe1`) o su valor
/// con signo (`-31`). Se devuelve ya desplazado, como lo guarda [`CompressedInstruction`].
fn lui_immediate(value: i64, span: Span) -> LineResult<i32> {
    let signed = if (0x8_0000..=0xf_ffff).contains(&value) {
        value - 0x10_0000
    } else {
        value
    };
    if signed == 0 || !(-32..=31).contains(&signed) {
        return Err(LineError::new(
            span,
            format!(
                "c.lui: el inmediato va de 1 a 0x1f o de 0xfffe0 a 0xfffff (6 bits con signo, \
                 distinto de cero); vale {value}"
            ),
        ));
    }
    // Cabe en 6 bits, así que el desplazamiento no se sale de 32 bits.
    Ok((signed as i32) << 12)
}

struct Parts {
    rd: Option<(Reg, Span)>,
    rs1: Option<(Reg, Span)>,
    rs2: Option<(Reg, Span)>,
    imm: Option<(i32, Span)>,
}

/// Traduce la sentencia de la comprimida `spec` situada en `pc`.
pub fn expand_compressed(
    spec: &'static CompressedSpec,
    statement: &Statement,
    pc: u32,
    context: &Context<'_>,
) -> LineResult<CompressedEmitted> {
    let name = spec.name;
    let operands = statement.operands.as_slice();
    let wrong_form = || {
        LineError::new(
            statement.span(),
            format!("operandos no válidos; se usa así: {}", spec.syntax()),
        )
    };
    let value = |operand: &Operand| -> LineResult<(i32, Span)> {
        let value = context.value(expr(operand)?)?;
        if spec.mnemonic == CMnemonic::CLui {
            return Ok((lui_immediate(value, operand.span)?, operand.span));
        }
        i32::try_from(value)
            .map(|imm| (imm, operand.span))
            .map_err(|_| {
                LineError::new(
                    operand.span,
                    format!("el valor {value} no cabe en el inmediato"),
                )
            })
    };
    let offset = |operand: &Operand| -> LineResult<(i32, Span)> {
        let target = context.value(expr(operand)?)?;
        let target = u32::try_from(target).map_err(|_| {
            LineError::new(operand.span, format!("{target} no es una dirección válida"))
        })?;
        Ok((target.wrapping_sub(pc) as i32, operand.span))
    };
    let memory = |operand: &Operand| -> LineResult<((i32, Span), (Reg, Span))> {
        let OperandKind::Memory { offset, base } = &operand.kind else {
            return Err(wrong_form());
        };
        let imm = match offset {
            Some(offset) => {
                let value = context.value(offset)?;
                i32::try_from(value).map_err(|_| {
                    LineError::new(
                        operand.span,
                        format!("el valor {value} no cabe en el inmediato"),
                    )
                })?
            }
            None => 0,
        };
        Ok(((imm, operand.span), (*base, operand.span)))
    };
    let at = |operand: &Operand| -> LineResult<(Reg, Span)> { Ok((reg(operand)?, operand.span)) };

    let mut parts = Parts {
        rd: None,
        rs1: None,
        rs2: None,
        imm: None,
    };
    match (spec.operands, operands) {
        (COperands::None, []) => {}
        (COperands::RdRs2, [rd, rs2]) => {
            parts.rd = Some(at(rd)?);
            parts.rs2 = Some(at(rs2)?);
        }
        (COperands::RdImm, [rd, imm]) => {
            parts.rd = Some(at(rd)?);
            parts.imm = Some(value(imm)?);
        }
        (COperands::SpImm, [base, imm]) => {
            sp(name, reg(base)?, base.span)?;
            parts.imm = Some(value(imm)?);
        }
        (COperands::RdSpImm, [rd, base, imm]) => {
            sp(name, reg(base)?, base.span)?;
            parts.rd = Some(at(rd)?);
            parts.imm = Some(value(imm)?);
        }
        (COperands::RdOffsetRs1, [rd, address]) => {
            let (imm, base) = memory(address)?;
            parts.rd = Some(at(rd)?);
            parts.rs1 = Some(base);
            parts.imm = Some(imm);
        }
        (COperands::Rs2OffsetRs1, [rs2, address]) => {
            let (imm, base) = memory(address)?;
            parts.rs2 = Some(at(rs2)?);
            parts.rs1 = Some(base);
            parts.imm = Some(imm);
        }
        (COperands::RdOffsetSp, [rd, address]) => {
            let (imm, (base, span)) = memory(address)?;
            sp(name, base, span)?;
            parts.rd = Some(at(rd)?);
            parts.imm = Some(imm);
        }
        (COperands::Rs2OffsetSp, [rs2, address]) => {
            let (imm, (base, span)) = memory(address)?;
            sp(name, base, span)?;
            parts.rs2 = Some(at(rs2)?);
            parts.imm = Some(imm);
        }
        (COperands::Rs1Target, [rs1, target]) => {
            parts.rs1 = Some(at(rs1)?);
            parts.imm = Some(offset(target)?);
        }
        (COperands::Target, [target]) => parts.imm = Some(offset(target)?),
        (COperands::Rs1, [rs1]) => parts.rs1 = Some(at(rs1)?),
        _ => return Err(wrong_form()),
    }
    // En las formas de dos operandos el destino es también el primer operando fuente.
    if spec.tied() {
        parts.rs1 = parts.rd;
    }
    let pick = |part: Option<(Reg, Span)>| part.map_or(Reg::ZERO, |(reg, _)| reg);
    let (imm, immediate) = parts.imm.unwrap_or((0, statement.span()));
    Ok(CompressedEmitted {
        instruction: CompressedInstruction::new(
            spec.mnemonic,
            pick(parts.rd),
            pick(parts.rs1),
            pick(parts.rs2),
            imm,
        ),
        registers: [parts.rd, parts.rs1, parts.rs2],
        immediate,
        statement: statement.span(),
    })
}

/// Relleno de 2 bytes de los huecos de `.align` en el código con C (ADR 0007, punto 7).
pub const C_NOP: u16 = 0x0001;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn c_nop_is_the_table_encoding() {
        let nop = CompressedInstruction::new(CMnemonic::CNop, Reg::ZERO, Reg::ZERO, Reg::ZERO, 0);
        assert_eq!(nop.encode(), Ok(C_NOP));
    }

    #[test]
    fn lui_accepts_both_gas_forms() {
        let span = Span::default();
        assert_eq!(lui_immediate(0x1f, span), Ok(0x1f << 12));
        assert_eq!(lui_immediate(0xfffe1, span), Ok(-31 << 12));
        assert_eq!(lui_immediate(-32, span), Ok(-32 << 12));
        for bad in [0, 0x20, 0xfffdf, 0x10_0000, -33] {
            assert!(lui_immediate(bad, span).is_err(), "{bad:#x}");
        }
    }
}
