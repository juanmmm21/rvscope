//! Memoria little-endian dispersa con accesos de 1, 2, 4 y 8 bytes comprobados contra el mapa.
//! Por dentro el espacio es de 32 bits en las dos bases; lo que pide el programa es una dirección
//! del ancho de la base que se traduce con [`crate::xlen::physical`].

use std::collections::BTreeMap;

use rv_asm::Program;
use rv_isa::{Base, Isa, is_compressed};
use serde::Serialize;
use thiserror::Error;

use crate::devices::touches_switches;
use crate::map::{MapError, MemoryMap, SegmentKind};
use crate::xlen;

/// Las páginas solo existen cuando se escriben: un programa pequeño con la pila en 0x7fff_fff0
/// no reserva 2 GiB, y clonar la memoria para las instantáneas del paso atrás sale barato.
const PAGE_BITS: u32 = 12;
const PAGE_SIZE: usize = 1 << PAGE_BITS;
const PAGE_MASK: u32 = (1 << PAGE_BITS) - 1;

type Page = Box<[u8; PAGE_SIZE]>;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Width {
    Byte,
    Half,
    Word,
    /// Solo RV64 (`ld`, `sd`).
    Double,
}

impl Width {
    pub fn bytes(self) -> u32 {
        match self {
            Width::Byte => 1,
            Width::Half => 2,
            Width::Word => 4,
            Width::Double => 8,
        }
    }

    fn name(self) -> &'static str {
        match self {
            Width::Byte => "byte",
            Width::Half => "media palabra",
            Width::Word => "palabra",
            Width::Double => "doble palabra",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum AccessKind {
    Fetch,
    Load,
    Store,
}

impl AccessKind {
    fn name(self) -> &'static str {
        match self {
            AccessKind::Fetch => "leer la instrucción",
            AccessKind::Load => "leer",
            AccessKind::Store => "escribir",
        }
    }
}

/// Excepción de un acceso a memoria; el procesador la convierte en una parada con mensaje.
#[derive(Clone, Copy, Debug, Error, PartialEq, Eq, Serialize)]
pub enum MemoryError {
    #[error(
        "no se puede {access} en 0x{address:08x}: no pertenece a ningún segmento",
        access = .access.name()
    )]
    Unmapped {
        #[serde(serialize_with = "crate::wide::value")]
        address: u64,
        access: AccessKind,
    },
    #[error(
        "no se puede {access} en 0x{address:08x}: una {width} debe estar alineada a {align} bytes",
        access = .access.name(), width = .width.name(), align = .width.bytes()
    )]
    Misaligned {
        #[serde(serialize_with = "crate::wide::value")]
        address: u64,
        width: Width,
        access: AccessKind,
    },
    #[error(
        "no se puede {access} en 0x{address:08x}: el segmento de {segment} no lo permite",
        access = .access.name(), segment = .segment.name()
    )]
    PermissionDenied {
        #[serde(serialize_with = "crate::wide::value")]
        address: u64,
        access: AccessKind,
        segment: SegmentKind,
    },
    #[error("no se puede escribir en 0x{address:08x}: los interruptores son de solo lectura")]
    ReadOnlyDevice {
        #[serde(serialize_with = "crate::wide::value")]
        address: u64,
    },
}

impl MemoryError {
    pub fn address(&self) -> u64 {
        match *self {
            MemoryError::Unmapped { address, .. }
            | MemoryError::Misaligned { address, .. }
            | MemoryError::PermissionDenied { address, .. }
            | MemoryError::ReadOnlyDevice { address } => address,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Memory {
    map: MemoryMap,
    /// Dice cómo se traducen las direcciones que pide el programa.
    base: Base,
    pages: BTreeMap<u32, Page>,
}

impl Memory {
    /// Memoria vacía (todo a cero) con el mapa dado, para programas de RV32.
    pub fn new(map: MemoryMap) -> Memory {
        Memory::for_base(map, Base::Rv32)
    }

    /// Memoria vacía con el mapa dado y las direcciones de la base `base`.
    pub fn for_base(map: MemoryMap, base: Base) -> Memory {
        Memory {
            map,
            base,
            pages: BTreeMap::new(),
        }
    }

    /// Memoria con el mapa por defecto y los segmentos del programa ya copiados.
    pub fn with_program(program: &Program) -> Result<Memory, MapError> {
        let mut memory = Memory::for_base(MemoryMap::for_program(program)?, program.isa.base);
        memory.poke(program.text.base, &program.text.bytes);
        memory.poke(program.data.base, &program.data.bytes);
        Ok(memory)
    }

    pub fn map(&self) -> &MemoryMap {
        &self.map
    }

    pub fn base(&self) -> Base {
        self.base
    }

    /// Lee la instrucción de `address`: alineada a 4 y en un segmento ejecutable.
    pub fn fetch(&self, address: u64) -> Result<u32, MemoryError> {
        let physical = self.check(address, Width::Word, AccessKind::Fetch)?;
        Ok(self.read_raw(physical, Width::Word) as u32)
    }

    /// Lee los bits de la instrucción de `address` según la ISA. Sin C es una palabra alineada a
    /// 4; con C se lee la media palabra de `address` (alineada a 2) y, si no es comprimida, la
    /// siguiente, porque una instrucción de 32 bits puede empezar en `pc % 4 == 2` y cruzar el
    /// final de una página o del código. Una comprimida vuelve en los 16 bits bajos.
    pub fn fetch_instruction(&self, address: u64, isa: Isa) -> Result<u32, MemoryError> {
        if !isa.compressed {
            return self.fetch(address);
        }
        let physical = self.check(address, Width::Half, AccessKind::Fetch)?;
        let low = self.read_raw(physical, Width::Half) as u32;
        if is_compressed(low as u16) {
            return Ok(low);
        }
        let next = xlen::truncate(self.base, address.wrapping_add(2));
        let physical = self.check(next, Width::Half, AccessKind::Fetch)?;
        Ok(low | ((self.read_raw(physical, Width::Half) as u32) << 16))
    }

    /// Lectura de datos extendida con ceros; extender el signo (`lb`, `lh`, `lw` en RV64) es cosa
    /// del procesador.
    pub fn load(&self, address: u64, width: Width) -> Result<u64, MemoryError> {
        let physical = self.check(address, width, AccessKind::Load)?;
        Ok(self.read_raw(physical, width))
    }

    /// Escribe los `width` bytes bajos de `value`.
    pub fn store(&mut self, address: u64, width: Width, value: u64) -> Result<(), MemoryError> {
        let physical = self.check(address, width, AccessKind::Store)?;
        let bytes = value.to_le_bytes();
        let size = width.bytes() as usize;
        for (offset, byte) in bytes.iter().take(size).enumerate() {
            self.write_byte(physical.wrapping_add(offset as u32), *byte);
        }
        Ok(())
    }

    /// Bytes de `[address, address + len)` sin comprobar nada, para que la interfaz pinte la
    /// memoria; lo que no está en ningún segmento se lee como cero. Se para al llegar a 2^32.
    pub fn peek(&self, address: u32, len: u32) -> Vec<u8> {
        let end = (u64::from(address) + u64::from(len)).min(1 << 32);
        (u64::from(address)..end)
            .map(|current| self.read_byte(current as u32))
            .collect()
    }

    /// Escribe bytes sin comprobar permisos: carga del programa y periféricos movidos desde la
    /// interfaz. Lo que caería fuera de 2^32 se descarta.
    pub fn poke(&mut self, address: u32, bytes: &[u8]) {
        for (offset, byte) in bytes.iter().enumerate() {
            let Some(current) = u32::try_from(offset)
                .ok()
                .and_then(|offset| address.checked_add(offset))
            else {
                break;
            };
            self.write_byte(current, *byte);
        }
    }

    /// Comprueba el acceso y devuelve su dirección física. Los errores llevan la dirección tal
    /// como la pidió el programa.
    pub(crate) fn check(
        &self,
        address: u64,
        width: Width,
        access: AccessKind,
    ) -> Result<u32, MemoryError> {
        let size = width.bytes();
        if address % u64::from(size) != 0 {
            return Err(MemoryError::Misaligned {
                address,
                width,
                access,
            });
        }
        let physical =
            xlen::physical(self.base, address).ok_or(MemoryError::Unmapped { address, access })?;
        let region = self
            .map
            .region_at(physical)
            .filter(|region| region.contains(physical, size))
            .ok_or(MemoryError::Unmapped { address, access })?;
        let allowed = match access {
            AccessKind::Fetch => region.permissions.execute,
            AccessKind::Load => region.permissions.read,
            AccessKind::Store => region.permissions.write,
        };
        // Los interruptores los mueve el usuario (ADR 0005): si el programa pudiera escribirlos,
        // se moverían solos en la pantalla.
        if allowed
            && access == AccessKind::Store
            && region.kind == SegmentKind::Io
            && touches_switches(physical, size)
        {
            return Err(MemoryError::ReadOnlyDevice { address });
        }
        if allowed {
            Ok(physical)
        } else {
            Err(MemoryError::PermissionDenied {
                address,
                access,
                segment: region.kind,
            })
        }
    }

    fn read_raw(&self, address: u32, width: Width) -> u64 {
        let mut bytes = [0u8; 8];
        let size = width.bytes() as usize;
        for (offset, byte) in bytes.iter_mut().take(size).enumerate() {
            *byte = self.read_byte(address.wrapping_add(offset as u32));
        }
        u64::from_le_bytes(bytes)
    }

    fn read_byte(&self, address: u32) -> u8 {
        self.pages
            .get(&(address >> PAGE_BITS))
            .and_then(|page| page.get((address & PAGE_MASK) as usize))
            .copied()
            .unwrap_or(0)
    }

    fn write_byte(&mut self, address: u32, value: u8) {
        let page = self
            .pages
            .entry(address >> PAGE_BITS)
            .or_insert_with(|| Box::new([0; PAGE_SIZE]));
        if let Some(slot) = page.get_mut((address & PAGE_MASK) as usize) {
            *slot = value;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::map::{INITIAL_SP, IO_BASE};

    fn memory(source: &str) -> Memory {
        Memory::with_program(&rv_asm::assemble(source).unwrap()).unwrap()
    }

    #[test]
    fn program_is_loaded_and_fetched_little_endian() {
        let program = rv_asm::assemble("addi a0, zero, 5\nret\n").unwrap();
        let memory = Memory::with_program(&program).unwrap();
        assert_eq!(memory.fetch(0).unwrap(), program.listing[0].word);
        assert_eq!(memory.fetch(4).unwrap(), program.listing[1].word);
        assert_eq!(memory.peek(0, 4), program.text.bytes[..4].to_vec());
    }

    #[test]
    fn loads_are_zero_extended_and_little_endian() {
        let memory = memory(".data\n.word 0x80ff1234\n.text\nnop\n");
        assert_eq!(memory.load(0x1000_0000, Width::Word).unwrap(), 0x80ff_1234);
        assert_eq!(memory.load(0x1000_0000, Width::Half).unwrap(), 0x1234);
        assert_eq!(memory.load(0x1000_0002, Width::Half).unwrap(), 0x80ff);
        assert_eq!(memory.load(0x1000_0003, Width::Byte).unwrap(), 0x80);
    }

    #[test]
    fn stores_write_only_the_low_bytes() {
        let mut memory = memory("nop\n");
        memory.store(0x1000_0000, Width::Word, 0xaabb_ccdd).unwrap();
        memory.store(0x1000_0001, Width::Byte, 0x1234_5611).unwrap();
        memory.store(0x1000_0002, Width::Half, 0xffff_2233).unwrap();
        assert_eq!(memory.peek(0x1000_0000, 4), vec![0xdd, 0x11, 0x33, 0x22]);
        assert_eq!(memory.load(0x1000_0000, Width::Word).unwrap(), 0x2233_11dd);
    }

    #[test]
    fn stack_and_io_are_writable() {
        let mut memory = memory("nop\n");
        memory
            .store(u64::from(INITIAL_SP) - 4, Width::Word, 42)
            .unwrap();
        assert_eq!(
            memory.load(u64::from(INITIAL_SP) - 4, Width::Word).unwrap(),
            42
        );
        memory.store(0xffff_fffc, Width::Word, 7).unwrap();
        assert_eq!(memory.load(0xffff_fffc, Width::Word).unwrap(), 7);
        assert_eq!(memory.load(u64::from(IO_BASE), Width::Byte).unwrap(), 0);
    }

    #[test]
    fn misaligned_accesses_raise_an_exception() {
        let mut memory = memory("nop\nnop\n");
        assert_eq!(
            memory.load(0x1000_0001, Width::Half),
            Err(MemoryError::Misaligned {
                address: 0x1000_0001,
                width: Width::Half,
                access: AccessKind::Load
            })
        );
        assert!(matches!(
            memory.store(0x1000_0002, Width::Word, 0),
            Err(MemoryError::Misaligned { .. })
        ));
        assert!(matches!(
            memory.fetch(2),
            Err(MemoryError::Misaligned { .. })
        ));
        assert!(memory.load(0x1000_0001, Width::Byte).is_ok());
    }

    #[test]
    fn instruction_fetch_follows_the_isa() {
        let layout = rv_asm::Layout::default();
        let source = "c.li a0, 5\naddi a1, a0, 1\n";
        let program = rv_asm::assemble_with_isa(source, layout, Isa::RV32IMC).unwrap();
        let memory = Memory::with_program(&program).unwrap();
        assert_eq!(memory.fetch_instruction(0, Isa::RV32IMC), Ok(0x4515));
        assert_eq!(
            memory.fetch_instruction(2, Isa::RV32IMC),
            Ok(program.listing[1].word)
        );
        assert_eq!(
            memory.fetch_instruction(1, Isa::RV32IMC),
            Err(MemoryError::Misaligned {
                address: 1,
                width: Width::Half,
                access: AccessKind::Fetch
            })
        );
        // Sin C, la búsqueda es de 4 bytes alineados, como siempre.
        assert!(matches!(
            memory.fetch_instruction(2, Isa::RV32IM),
            Err(MemoryError::Misaligned {
                width: Width::Word,
                ..
            })
        ));
        assert_eq!(
            memory.fetch_instruction(0, Isa::RV32IM),
            Ok(u32::from_le_bytes([0x15, 0x45, 0x93, 0x05]))
        );
    }

    #[test]
    fn unmapped_addresses_raise_an_exception() {
        let mut memory = memory("nop\n");
        assert_eq!(
            memory.fetch(4),
            Err(MemoryError::Unmapped {
                address: 4,
                access: AccessKind::Fetch
            })
        );
        assert!(matches!(
            memory.load(0x2000_0000, Width::Word),
            Err(MemoryError::Unmapped { .. })
        ));
        assert!(matches!(
            memory.store(0x8000_0000, Width::Byte, 1),
            Err(MemoryError::Unmapped { .. })
        ));
    }

    #[test]
    fn permissions_are_enforced_per_segment() {
        let mut memory = memory("nop\n");
        assert_eq!(
            memory.store(0, Width::Word, 0),
            Err(MemoryError::PermissionDenied {
                address: 0,
                access: AccessKind::Store,
                segment: SegmentKind::Text
            })
        );
        assert!(memory.load(0, Width::Word).is_ok());
        assert!(matches!(
            memory.fetch(0x1000_0000),
            Err(MemoryError::PermissionDenied {
                segment: SegmentKind::Data,
                ..
            })
        ));
    }

    #[test]
    fn errors_read_well_in_spanish() {
        let memory = memory("nop\n");
        let error = memory.load(0x1000_0002, Width::Word).unwrap_err();
        assert_eq!(
            error.to_string(),
            "no se puede leer en 0x10000002: una palabra debe estar alineada a 4 bytes"
        );
        assert_eq!(error.address(), 0x1000_0002);
        let error = memory.fetch(0x1000_0000).unwrap_err();
        assert_eq!(
            error.to_string(),
            "no se puede leer la instrucción en 0x10000000: el segmento de datos no lo permite"
        );
    }

    #[test]
    fn accesses_across_pages_and_peek_at_the_top() {
        let mut memory = memory("nop\n");
        memory.poke(0x1000_0ffe, &[1, 2, 3, 4]);
        assert_eq!(memory.load(0x1000_0ffc, Width::Word).unwrap(), 0x0201_0000);
        assert_eq!(memory.load(0x1000_1000, Width::Half).unwrap(), 0x0403);
        memory.poke(0xffff_fffe, &[9, 9, 9, 9]);
        assert_eq!(memory.peek(0xffff_fffc, 16), vec![0, 0, 9, 9]);
    }

    #[test]
    fn clones_are_independent_snapshots() {
        let mut memory = memory("nop\n");
        memory.store(0x1000_0000, Width::Word, 1).unwrap();
        let snapshot = memory.clone();
        memory.store(0x1000_0000, Width::Word, 2).unwrap();
        assert_eq!(snapshot.load(0x1000_0000, Width::Word).unwrap(), 1);
        assert_ne!(snapshot, memory);
    }
}
