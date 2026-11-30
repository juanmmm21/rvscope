//! Variante de la ISA con la que se ensambla y se ejecuta (ADR 0007).
//!
//! De momento la base es siempre RV32IM y lo único que se elige es la extensión C; la base de
//! 64 bits llega en su propio paso del roadmap.

use std::fmt;
use std::str::FromStr;

use serde::Serialize;
use thiserror::Error;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash, Serialize)]
pub struct Isa {
    /// Extensión C: instrucciones comprimidas de 16 bits y saltos a direcciones pares.
    pub compressed: bool,
}

#[derive(Clone, Debug, Error, PartialEq, Eq)]
#[error("ISA desconocida «{0}»; las admitidas son rv32im y rv32imc")]
pub struct UnknownIsa(pub String);

impl Isa {
    /// La de clase, y la que se usa si no se elige otra.
    pub const RV32IM: Isa = Isa { compressed: false };
    pub const RV32IMC: Isa = Isa { compressed: true };

    pub fn name(self) -> &'static str {
        if self.compressed { "RV32IMC" } else { "RV32IM" }
    }

    /// Alineamiento de las instrucciones en bytes: con C, IALIGN pasa a 16 bits.
    pub fn instruction_alignment(self) -> u32 {
        if self.compressed { 2 } else { 4 }
    }
}

impl fmt::Display for Isa {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str(self.name())
    }
}

impl FromStr for Isa {
    type Err = UnknownIsa;

    /// Acepta el nombre sin distinguir mayúsculas (`rv32im`, `RV32IMC`).
    fn from_str(text: &str) -> Result<Isa, UnknownIsa> {
        match text.to_ascii_lowercase().as_str() {
            "rv32im" => Ok(Isa::RV32IM),
            "rv32imc" => Ok(Isa::RV32IMC),
            _ => Err(UnknownIsa(text.to_owned())),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_is_the_classroom_isa() {
        assert_eq!(Isa::default(), Isa::RV32IM);
        assert_eq!(Isa::default().instruction_alignment(), 4);
        assert_eq!(Isa::RV32IMC.instruction_alignment(), 2);
    }

    #[test]
    fn names_round_trip() {
        for isa in [Isa::RV32IM, Isa::RV32IMC] {
            assert_eq!(isa.name().parse::<Isa>(), Ok(isa));
            assert_eq!(isa.to_string().to_lowercase().parse::<Isa>(), Ok(isa));
        }
        assert_eq!(
            "rv64gc".parse::<Isa>(),
            Err(UnknownIsa("rv64gc".to_owned()))
        );
    }
}
