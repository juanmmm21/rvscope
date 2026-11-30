//! Valores del ancho de la base (XLEN). El núcleo guarda registros, `pc` y direcciones en `u64`
//! en las dos bases; en RV32 se mantienen siempre en los 32 bits bajos con ceros arriba, así que
//! un valor de RV32 es el mismo número que antes de que existiera RV64 (ADR 0007).

use rv_isa::Base;

/// Deja `value` en el ancho de la base: en RV32 se queda con los 32 bits bajos.
pub fn truncate(base: Base, value: u64) -> u64 {
    match base {
        Base::Rv32 => u64::from(value as u32),
        Base::Rv64 => value,
    }
}

/// `value` leído como entero con signo del ancho de la base.
pub fn signed(base: Base, value: u64) -> i64 {
    match base {
        Base::Rv32 => i64::from(value as u32 as i32),
        Base::Rv64 => value as i64,
    }
}

/// Un inmediato de la instrucción con el signo extendido al ancho de la base.
pub fn immediate(base: Base, imm: i32) -> u64 {
    truncate(base, i64::from(imm) as u64)
}

/// Resultado de 32 bits de una instrucción `*w` de RV64: se extiende su signo a 64 bits.
pub fn sign_extend_word(base: Base, word: u32) -> u64 {
    truncate(base, i64::from(word as i32) as u64)
}

/// Dirección del espacio físico de 32 bits que corresponde a `address`. El mapa es el mismo en
/// las dos bases (ADR 0007, punto 8): en RV64 solo existen las direcciones que son la extensión
/// de signo de una de 32 bits, así que el texto, los datos y la pila siguen abajo y la E/S pasa
/// a `0xFFFF_FFFF_FFFF_0000`. Cualquier otra no pertenece a ningún segmento.
pub fn physical(base: Base, address: u64) -> Option<u32> {
    let low = address as u32;
    let canonical = match base {
        Base::Rv32 => u64::from(low),
        Base::Rv64 => i64::from(low as i32) as u64,
    };
    (canonical == address).then_some(low)
}

/// Lo contrario de [`physical`]: cómo ve el programa una dirección física.
pub fn virtual_address(base: Base, physical: u32) -> u64 {
    match base {
        Base::Rv32 => u64::from(physical),
        Base::Rv64 => i64::from(physical as i32) as u64,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rv32_keeps_the_low_half_and_rv64_everything() {
        assert_eq!(truncate(Base::Rv32, 0x1_2345_6789), 0x2345_6789);
        assert_eq!(truncate(Base::Rv64, 0x1_2345_6789), 0x1_2345_6789);
        assert_eq!(signed(Base::Rv32, 0xffff_ffff), -1);
        assert_eq!(signed(Base::Rv64, 0xffff_ffff), 0xffff_ffff);
        assert_eq!(immediate(Base::Rv32, -1), 0xffff_ffff);
        assert_eq!(immediate(Base::Rv64, -1), u64::MAX);
        assert_eq!(
            sign_extend_word(Base::Rv64, 0x8000_0000),
            0xffff_ffff_8000_0000
        );
        assert_eq!(sign_extend_word(Base::Rv64, 0x7fff_ffff), 0x7fff_ffff);
    }

    #[test]
    fn rv64_addresses_are_the_sign_extension_of_the_32_bit_map() {
        assert_eq!(physical(Base::Rv32, 0xffff_0000), Some(0xffff_0000));
        assert_eq!(physical(Base::Rv32, 0x1_0000_0000), None);
        assert_eq!(physical(Base::Rv64, 0x1000_0000), Some(0x1000_0000));
        assert_eq!(
            physical(Base::Rv64, 0xffff_ffff_ffff_0000),
            Some(0xffff_0000)
        );
        assert_eq!(physical(Base::Rv64, 0xffff_0000), None);
        assert_eq!(physical(Base::Rv64, 0x1_1000_0000), None);
        for address in [0, 0x7fff_fff0, 0x8000_0000, 0xffff_fffc] {
            for base in [Base::Rv32, Base::Rv64] {
                assert_eq!(
                    physical(base, virtual_address(base, address)),
                    Some(address)
                );
            }
        }
    }
}
