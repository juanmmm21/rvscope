//! Periféricos mapeados en memoria (ADR 0005): LEDs, interruptores y pantalla de píxeles. Son
//! vistas sobre bytes de la zona de E/S; aquí solo se interpretan.

use serde::Serialize;

use crate::memory::Memory;

/// Palabra de los LEDs: los bits 0–15 encienden los LEDs 0–15.
pub const LEDS_ADDRESS: u32 = 0xFFFF_0000;
/// Palabra de los interruptores: los bits 0–15; solo lectura para el programa.
pub const SWITCHES_ADDRESS: u32 = 0xFFFF_0004;
pub const LED_COUNT: u32 = 16;
pub const SWITCH_COUNT: u32 = 16;
/// Pantalla de `DISPLAY_WIDTH` × `DISPLAY_HEIGHT` píxeles, una palabra `0x00RRGGBB` por píxel
/// en orden de filas.
pub const DISPLAY_ADDRESS: u32 = 0xFFFF_1000;
pub const DISPLAY_WIDTH: u32 = 32;
pub const DISPLAY_HEIGHT: u32 = 32;
pub const DISPLAY_BYTES: u32 = DISPLAY_WIDTH * DISPLAY_HEIGHT * 4;

const DEVICE_MASK: u32 = (1 << LED_COUNT) - 1;

/// Si `[address, address + size)` toca la palabra de los interruptores.
pub(crate) fn touches_switches(address: u32, size: u32) -> bool {
    let start = u64::from(address);
    let end = start + u64::from(size);
    let switches = u64::from(SWITCHES_ADDRESS);
    start < switches + 4 && end > switches
}

/// Estado de LEDs e interruptores, un bit por elemento.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
pub struct DevicesState {
    pub leds: u16,
    pub switches: u16,
}

/// Lee LEDs e interruptores de la memoria.
pub fn devices_state(memory: &Memory) -> DevicesState {
    DevicesState {
        leds: low_half(word(memory, LEDS_ADDRESS)),
        switches: low_half(word(memory, SWITCHES_ADDRESS)),
    }
}

/// Pone los interruptores; los bits altos de su palabra quedan a cero.
pub fn set_switches(memory: &mut Memory, switches: u16) {
    memory.poke(SWITCHES_ADDRESS, &u32::from(switches).to_le_bytes());
}

/// Pantalla en RGBA (4 bytes por píxel, alfa opaco) en orden de filas, lista para un `ImageData`.
pub fn display_rgba(memory: &Memory) -> Vec<u8> {
    memory
        .peek(DISPLAY_ADDRESS, DISPLAY_BYTES)
        .chunks_exact(4)
        .flat_map(|pixel| match pixel {
            // Palabra little-endian 0x00RRGGBB: los bytes llegan como B, G, R, 0.
            [blue, green, red, _] => [*red, *green, *blue, 0xff],
            _ => [0, 0, 0, 0xff],
        })
        .collect()
}

fn word(memory: &Memory, address: u32) -> u32 {
    let bytes = memory.peek(address, 4);
    match bytes.as_slice() {
        [a, b, c, d] => u32::from_le_bytes([*a, *b, *c, *d]),
        _ => 0,
    }
}

fn low_half(value: u32) -> u16 {
    u16::try_from(value & DEVICE_MASK).unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::memory::{MemoryError, Width};

    const LEDS: u64 = LEDS_ADDRESS as u64;
    const SWITCHES: u64 = SWITCHES_ADDRESS as u64;

    fn memory() -> Memory {
        Memory::with_program(&rv_asm::assemble("nop\n").unwrap()).unwrap()
    }

    #[test]
    fn leds_read_the_low_half_of_their_word() {
        let mut memory = memory();
        memory.store(LEDS, Width::Word, 0xabcd_8001).unwrap();
        assert_eq!(devices_state(&memory).leds, 0x8001);
        assert_eq!(memory.load(LEDS, Width::Word).unwrap(), 0xabcd_8001);
    }

    #[test]
    fn switches_are_set_by_the_user_and_read_only_for_the_program() {
        let mut memory = memory();
        set_switches(&mut memory, 0x00f5);
        assert_eq!(devices_state(&memory).switches, 0x00f5);
        assert_eq!(memory.load(SWITCHES, Width::Word).unwrap(), 0x00f5);
        assert_eq!(memory.load(SWITCHES + 1, Width::Byte).unwrap(), 0);
        for (address, width) in [
            (SWITCHES, Width::Word),
            (SWITCHES + 2, Width::Half),
            (SWITCHES + 3, Width::Byte),
        ] {
            let error = memory.store(address, width, 0).unwrap_err();
            assert_eq!(error, MemoryError::ReadOnlyDevice { address });
        }
        assert_eq!(
            memory
                .store(SWITCHES, Width::Word, 0)
                .unwrap_err()
                .to_string(),
            "no se puede escribir en 0xffff0004: los interruptores son de solo lectura"
        );
        assert!(memory.store(LEDS + 3, Width::Byte, 1).is_ok());
        assert!(memory.store(SWITCHES + 4, Width::Word, 1).is_ok());
        assert_eq!(devices_state(&memory).switches, 0x00f5);
    }

    #[test]
    fn display_is_converted_to_opaque_rgba() {
        let mut memory = memory();
        let pixel = |x: u32, y: u32| u64::from(DISPLAY_ADDRESS + 4 * (DISPLAY_WIDTH * y + x));
        memory.store(pixel(0, 0), Width::Word, 0xff12_3456).unwrap();
        memory
            .store(pixel(31, 31), Width::Word, 0x00c4_f27e)
            .unwrap();
        let rgba = display_rgba(&memory);
        assert_eq!(rgba.len(), (DISPLAY_WIDTH * DISPLAY_HEIGHT * 4) as usize);
        assert_eq!(rgba[..8], [0x12, 0x34, 0x56, 0xff, 0, 0, 0, 0xff]);
        assert_eq!(rgba[rgba.len() - 4..], [0xc4, 0xf2, 0x7e, 0xff]);
    }

    // En RV64 los periféricos están en la extensión de signo de sus direcciones (ADR 0007).
    #[test]
    fn rv64_programs_reach_the_devices_at_the_sign_extended_addresses() {
        let program =
            rv_asm::assemble_with_isa("nop\n", rv_asm::Layout::default(), rv_isa::Isa::RV64IM)
                .unwrap();
        let mut memory = Memory::with_program(&program).unwrap();
        let leds = crate::xlen::virtual_address(rv_isa::Base::Rv64, LEDS_ADDRESS);
        assert_eq!(leds, 0xffff_ffff_ffff_0000);
        memory.store(leds, Width::Word, 0x8001).unwrap();
        assert_eq!(devices_state(&memory).leds, 0x8001);
        let switches = leds + 4;
        assert_eq!(
            memory.store(switches, Width::Word, 0),
            Err(MemoryError::ReadOnlyDevice { address: switches })
        );
        assert!(matches!(
            memory.load(u64::from(LEDS_ADDRESS), Width::Word),
            Err(MemoryError::Unmapped { .. })
        ));
    }

    #[test]
    fn device_ranges_fit_in_the_io_zone() {
        const { assert!(LEDS_ADDRESS >= crate::map::IO_BASE) };
        assert!(touches_switches(SWITCHES_ADDRESS + 3, 1));
        assert!(!touches_switches(LEDS_ADDRESS, 4));
        assert!(!touches_switches(SWITCHES_ADDRESS + 4, 4));
        const { assert!((DISPLAY_ADDRESS as u64) + (DISPLAY_BYTES as u64) <= crate::map::IO_END) };
    }
}
