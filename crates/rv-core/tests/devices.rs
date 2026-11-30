//! Periféricos mapeados en memoria (ADR 0005) en todos los modelos: un programa que lee los
//! interruptores, enciende los LEDs y dibuja en la pantalla deja el mismo estado en todos, y
//! escribir en los interruptores para igual en todos.

#![allow(clippy::unwrap_used)]

use rv_asm::assemble;
use rv_core::{
    DISPLAY_WIDTH, LEDS_ADDRESS, MemoryError, Model, Processor, RunOutcome, SWITCHES_ADDRESS, Trap,
    devices_state, display_rgba,
};

/// Copia los interruptores a los LEDs invertidos, pinta la diagonal de la pantalla con el
/// color que indica el byte bajo de los interruptores y sale con su suma de bits.
const DRAW: &str = "
    .equ IO, 0xffff0000
    .equ SCREEN, 0xffff1000
        li   t0, IO
        lw   t1, 4(t0)          # interruptores
        not  t2, t1
        sw   t2, 0(t0)          # LEDs
        andi t3, t1, 0xff
        slli t3, t3, 8          # verde
        li   t4, SCREEN
        li   t5, 32
        li   t6, 0
    diagonal:
        sw   t3, 0(t4)
        addi t4, t4, 132        # siguiente fila, siguiente columna
        addi t6, t6, 1
        blt  t6, t5, diagonal
        li   a0, 0
    count:
        beqz t1, done
        andi a1, t1, 1
        add  a0, a0, a1
        srli t1, t1, 1
        j    count
    done:
        li   a7, 93
        ecall
";

#[test]
fn every_model_sees_and_draws_the_same_devices() {
    let program = assemble(DRAW).unwrap();
    let mut reference = None;
    for model in Model::ALL.into_iter().filter(|model| model.is_equivalent()) {
        let mut machine = model.boot(&program).unwrap();
        machine.set_switches(0b1010_0000_1111_0001);
        assert!(matches!(machine.run(10_000), RunOutcome::Halted(_)));
        let halt = machine.halt().unwrap();
        assert_eq!(halt.trap, Trap::Exited { code: 7 }, "{}", model.id());
        let state = machine.state();
        let devices = devices_state(&state.memory);
        assert_eq!(devices.switches, 0b1010_0000_1111_0001);
        assert_eq!(devices.leds, !0b1010_0000_1111_0001u16, "{}", model.id());
        let rgba = display_rgba(&state.memory);
        for y in 0..DISPLAY_WIDTH as usize {
            for x in 0..DISPLAY_WIDTH as usize {
                let at = 4 * (y * DISPLAY_WIDTH as usize + x);
                let expected = if x == y {
                    [0, 0xf1, 0, 0xff]
                } else {
                    [0, 0, 0, 0xff]
                };
                assert_eq!(rgba[at..at + 4], expected, "{} ({x}, {y})", model.id());
            }
        }
        match &reference {
            None => reference = Some(state.clone()),
            Some(first) => assert_eq!(first, state, "{}", model.id()),
        }
    }
}

#[test]
fn writing_the_switches_halts_every_model_at_the_same_place() {
    let program = assemble(
        "
        li t0, 0xffff0000
        li t1, 3
        sw t1, 0(t0)
        sb t1, 6(t0)
        li a7, 10
        ecall
        ",
    )
    .unwrap();
    for model in Model::ALL.into_iter().filter(|model| model.is_equivalent()) {
        let mut machine = model.boot(&program).unwrap();
        assert!(matches!(machine.run(1_000), RunOutcome::Halted(_)));
        let halt = machine.halt().unwrap();
        assert_eq!(
            halt.trap,
            Trap::Memory(MemoryError::ReadOnlyDevice {
                address: u64::from(SWITCHES_ADDRESS + 2)
            }),
            "{}",
            model.id()
        );
        let state = machine.state();
        assert_eq!(state.memory.peek(LEDS_ADDRESS, 4), vec![3, 0, 0, 0]);
        assert_eq!(devices_state(&state.memory).switches, 0);
    }
}

#[test]
fn switches_moved_between_cycles_are_seen_by_the_next_read() {
    let program = assemble(
        "
        li t0, 0xffff0000
    poll:
        lw t1, 4(t0)
        beqz t1, poll
        sw t1, 0(t0)
        li a7, 10
        ecall
        ",
    )
    .unwrap();
    for model in Model::ALL.into_iter().filter(|model| model.is_equivalent()) {
        let mut machine = model.boot(&program).unwrap();
        assert!(matches!(machine.run(200), RunOutcome::CycleLimit));
        machine.set_switches(0x0040);
        assert!(matches!(machine.run(200), RunOutcome::Halted(_)));
        assert_eq!(devices_state(&machine.state().memory).leds, 0x0040);
    }
}
