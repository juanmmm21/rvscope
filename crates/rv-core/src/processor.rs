//! Contrato común de los modelos de procesador y lo que cuentan de cada ciclo.

use rv_isa::{CompressedInstruction, DecodeError, Instruction, Reg};
use serde::Serialize;
use thiserror::Error;

use crate::memory::{AccessKind, MemoryError, Width};
use crate::state::ArchState;
use crate::syscall::Console;
use crate::view::PipelineView;

/// Motivo por el que el procesador se detiene. La instrucción que lo provoca no se retira:
/// el estado queda como justo antes de ejecutarla.
#[derive(Clone, Copy, Debug, Error, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Trap {
    #[error(transparent)]
    Memory(#[from] MemoryError),
    #[error(transparent)]
    Decode(#[from] DecodeError),
    #[error("salto a 0x{target:08x}: las instrucciones deben estar alineadas a 4 bytes")]
    MisalignedTarget {
        #[serde(serialize_with = "crate::wide::value")]
        target: u64,
    },
    #[error("ecall: servicio {number} desconocido (mira el número que hay en a7)")]
    UnknownSyscall {
        #[serde(serialize_with = "crate::wide::value")]
        number: u64,
    },
    #[error("ecall: lo leído no es un entero válido")]
    InvalidInteger,
    #[error("ecall: no queda entrada que leer")]
    EndOfInput,
    /// Fin normal del programa con una `ecall` de salida, que sí se retira.
    #[error("el programa terminó con código {code}")]
    Exited { code: i32 },
    #[error("punto de parada (ebreak)")]
    Breakpoint,
}

/// Parada definitiva: dónde y por qué.
#[derive(Clone, Copy, Debug, Error, PartialEq, Eq, Serialize)]
#[error("0x{pc:08x}: {trap}")]
pub struct Halt {
    #[serde(serialize_with = "crate::wide::value")]
    pub pc: u64,
    pub trap: Trap,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct RegisterWrite {
    pub reg: Reg,
    #[serde(serialize_with = "crate::wide::value")]
    pub value: u64,
}

/// Acceso a datos de una carga o un almacenamiento; en las cargas, `value` es lo leído ya
/// extendido y en los almacenamientos, lo escrito (solo cuentan los bytes de `width`).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct DataAccess {
    pub kind: AccessKind,
    #[serde(serialize_with = "crate::wide::value")]
    pub address: u64,
    pub width: Width,
    #[serde(serialize_with = "crate::wide::value")]
    pub value: u64,
}

/// Instrucción que termina y deja su efecto en el estado arquitectónico. La interfaz la usa
/// para resaltar lo que acaba de cambiar y la CLI para la traza.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct Retired {
    #[serde(serialize_with = "crate::wide::value")]
    pub pc: u64,
    /// Bits leídos; en una comprimida, la media palabra en los 16 bits bajos.
    pub word: u32,
    /// Lo que se ejecutó: en una comprimida, su expansión de 32 bits.
    pub instruction: Instruction,
    #[serde(serialize_with = "crate::wide::value")]
    pub next_pc: u64,
    /// La forma comprimida tal como se escribió, si lo era (ADR 0007).
    pub compressed: Option<CompressedInstruction>,
    /// `None` si la instrucción no escribe registro o escribe en `x0`.
    pub register_write: Option<RegisterWrite>,
    pub data_access: Option<DataAccess>,
}

impl Retired {
    /// Bytes que ocupa la instrucción: 2 si es comprimida y 4 si no.
    pub fn length(&self) -> u32 {
        if self.compressed.is_some() { 2 } else { 4 }
    }
}

/// Contadores de la ejecución. Los ciclos en que el programa espera entrada no cuentan, ni
/// tampoco el ciclo en que una excepción para el procesador sin retirar nada.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
pub struct Stats {
    pub cycles: u64,
    pub retired: u64,
    /// Ciclos en que la unidad de riesgos ha retenido una instrucción en ID (carga-uso con
    /// forwarding, cualquier dependencia sin él). Los vaciados no cuentan aquí.
    pub stalls: u64,
    /// Instrucciones buscadas que un salto ha descartado.
    pub flushed: u64,
    /// Ciclos en que se emitieron dos instrucciones a la vez (solo en la doble emisión).
    pub dual_issues: u64,
}

impl Stats {
    /// Ciclos por instrucción retirada; `None` si aún no se ha retirado ninguna.
    pub fn cpi(&self) -> Option<f64> {
        (self.retired > 0).then(|| self.cycles as f64 / self.retired as f64)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum RunOutcome {
    Halted(Halt),
    /// Se agotaron los ciclos pedidos sin pararse: un bucle infinito no cuelga la interfaz.
    CycleLimit,
    /// Una `ecall` de lectura espera entrada; se sigue tras añadirla a la consola.
    AwaitingInput,
}

/// Modelo de procesador. Todos comparten el mismo estado arquitectónico final para un mismo
/// programa; cambian la temporización y lo que se ve por dentro.
pub trait Processor {
    fn name(&self) -> &'static str;

    fn state(&self) -> &ArchState;

    fn stats(&self) -> Stats;

    fn halt(&self) -> Option<Halt>;

    /// Lo que hizo cada etapa en el último ciclo contado. Al pararse queda solo la etapa
    /// donde se retira, con la instrucción que ha terminado o fallado.
    fn view(&self) -> &PipelineView;

    /// Consola del programa, para darle entrada (la salida se lee en `state().console`).
    fn console_mut(&mut self) -> &mut Console;

    /// Mueve los interruptores (ADR 0005). Es entrada del usuario: quien ejecuta apunta en qué
    /// ciclo llega para repetirla igual.
    fn set_switches(&mut self, switches: u16);

    /// Cierto si el último ciclo no avanzó porque una `ecall` espera entrada. Esos ciclos no
    /// cuentan: la traza es la misma tarde lo que tarde en llegar la entrada.
    fn awaiting_input(&self) -> bool;

    /// Avanza un ciclo de reloj y devuelve las instrucciones retiradas en él (ninguna, una o
    /// varias según el modelo). Una vez parado no hace nada.
    fn step(&mut self) -> Vec<Retired>;

    /// Ejecuta hasta pararse o hasta `max_cycles` ciclos.
    fn run(&mut self, max_cycles: u64) -> RunOutcome {
        for _ in 0..max_cycles {
            if let Some(halt) = self.halt() {
                return RunOutcome::Halted(halt);
            }
            self.step();
            if self.awaiting_input() {
                return RunOutcome::AwaitingInput;
            }
        }
        match self.halt() {
            Some(halt) => RunOutcome::Halted(halt),
            None => RunOutcome::CycleLimit,
        }
    }
}
