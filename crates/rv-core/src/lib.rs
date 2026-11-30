//! Memoria, modelos de procesador y llamadas al sistema de rvscope.

mod cache;
mod devices;
mod dual_issue;
mod exec;
mod five_stage;
mod map;
mod memory;
mod model;
mod pipeline;
mod processor;
mod single_cycle;
mod state;
mod syscall;
mod trace;
mod view;
pub mod wide;
mod wires;
pub mod xlen;

pub use cache::{
    Cache, CacheAccess, CacheConfig, CacheConfigError, CacheOp, CacheStats, CacheSystem, Eviction,
    HistoryPoint, HitHistory, Line, MAX_HISTORY_POINTS, MAX_LINE_BYTES, MAX_SETS, MAX_WAYS,
    MIN_LINE_BYTES, Replacement, WritePolicy,
};
pub use devices::{
    DISPLAY_ADDRESS, DISPLAY_BYTES, DISPLAY_HEIGHT, DISPLAY_WIDTH, DevicesState, LED_COUNT,
    LEDS_ADDRESS, SWITCH_COUNT, SWITCHES_ADDRESS, devices_state, display_rgba, set_switches,
};
pub use dual_issue::DualIssue;
pub use exec::{AluOp, AluSource, BranchCond, LoadOp, Operation};
pub use five_stage::{FiveStage, Hazards};
pub use map::{
    DATA_SIZE, INITIAL_SP, IO_BASE, IO_END, MapError, MemoryMap, Permissions, Region, STACK_BASE,
    STACK_END, SegmentKind,
};
pub use memory::{AccessKind, Memory, MemoryError, Width};
pub use model::{Machine, Model};
pub use pipeline::Bypass;
pub use processor::{DataAccess, Halt, Processor, RegisterWrite, Retired, RunOutcome, Stats, Trap};
pub use single_cycle::SingleCycle;
pub use state::{ArchState, Registers};
pub use syscall::{Console, EcallEffect, SYSCALLS, SyscallInfo, SyscallKind, ecall};
pub use trace::{PipelineTrace, TraceBypass, TraceCell, TraceRow};
pub use view::{Control, Operand, PipelineView, Slot, SlotState, Stage, StageView, WriteSource};
pub use wires::{AluFunction, AluInput, AluWires, PcSource, Wires};
