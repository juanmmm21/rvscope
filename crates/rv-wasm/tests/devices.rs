//! Periféricos en la sesión (ADR 0005): los interruptores son entrada del usuario apuntada en su
//! paso, así que el paso atrás rehace exactamente lo que vio el programa; sobreviven a reiniciar
//! y la pantalla sale en RGBA.

#![allow(clippy::unwrap_used)]

use rv_core::{DevicesState, Model};
use rv_wasm::session::{Session, Snapshot, Status, StepOutcome};

/// Sondea los interruptores y copia cada valor nuevo a los LEDs y al primer píxel; acaba
/// cuando se enciende el interruptor 15.
const MIRROR: &str = "
        li   t0, 0xffff0000
        li   t2, 0xffff1000
        li   t3, 0x8000
poll:   lw   t1, 4(t0)
        sw   t1, 0(t0)
        slli t4, t1, 16
        sw   t4, 0(t2)
        and  t5, t1, t3
        beqz t5, poll
        li   a7, 10
        ecall
";

fn session(model: Model) -> Session {
    let mut session = Session::new();
    session.set_model(model.id()).unwrap();
    assert!(session.assemble(MIRROR).unwrap().ok);
    session
}

fn steps(session: &mut Session, count: usize) {
    for _ in 0..count {
        assert_eq!(session.step().unwrap(), StepOutcome::Stepped);
    }
}

fn devices(session: &Session) -> DevicesState {
    session.snapshot().unwrap().devices
}

#[test]
fn leds_follow_the_switches_while_running() {
    let mut session = session(Model::SingleCycle);
    steps(&mut session, 10);
    assert_eq!(devices(&session), DevicesState::default());
    session.set_switches(0x0005);
    // Una vuelta entera del bucle (seis instrucciones) más la carga de la siguiente.
    steps(&mut session, 12);
    assert_eq!(
        devices(&session),
        DevicesState {
            leds: 0x0005,
            switches: 0x0005
        }
    );
    session.set_switches(0x8001);
    session.run(1_000).unwrap();
    let snapshot = session.snapshot().unwrap();
    assert_eq!(snapshot.status, Status::Halted);
    assert_eq!(snapshot.devices.leds, 0x8001);
}

#[test]
fn step_back_replays_switch_changes_in_every_model() {
    for model in Model::ALL {
        let mut session = session(model);
        let mut history: Vec<Snapshot> = vec![session.snapshot().unwrap()];
        for (index, switches) in [0x0001u16, 0x0003, 0x0000, 0x00f0].into_iter().enumerate() {
            for _ in 0..7 + index {
                session.step().unwrap();
                history.push(session.snapshot().unwrap());
            }
            session.set_switches(switches);
            // El cambio se ve al momento en la instantánea del mismo paso.
            if let Some(last) = history.last_mut() {
                *last = session.snapshot().unwrap();
            }
        }
        assert_eq!(session.switches(), 0x00f0);
        history.pop();
        while let Some(expected) = history.pop() {
            assert!(session.step_back().unwrap(), "{}", model.id());
            let snapshot = session.snapshot().unwrap();
            // Volver atrás deja los interruptores donde están ahora; lo demás, igual que entonces.
            assert_eq!(snapshot.devices.switches, 0x00f0, "{}", model.id());
            assert_eq!(snapshot.registers, expected.registers, "{}", model.id());
            assert_eq!(
                snapshot.devices.leds,
                expected.devices.leds,
                "{}",
                model.id()
            );
            assert_eq!(snapshot.cycle, expected.cycle, "{}", model.id());
        }
        assert!(!session.step_back().unwrap());
    }
}

#[test]
fn switches_survive_reset_and_reassembling() {
    let mut session = Session::new();
    session.set_switches(0x8000);
    assert!(session.assemble(MIRROR).unwrap().ok);
    assert_eq!(devices(&session).switches, 0x8000);
    session.run(1_000).unwrap();
    assert_eq!(session.snapshot().unwrap().status, Status::Halted);
    assert_eq!(devices(&session).leds, 0x8000);
    session.reset().unwrap();
    assert_eq!(
        devices(&session),
        DevicesState {
            leds: 0,
            switches: 0x8000
        }
    );
    session.set_model(Model::DualIssue.id()).unwrap();
    assert_eq!(devices(&session).switches, 0x8000);
}

#[test]
fn moving_a_switch_does_not_answer_a_pending_read() {
    let mut session = Session::new();
    assert!(
        session
            .assemble("li a7, 5\necall\nli a7, 10\necall\n")
            .unwrap()
            .ok
    );
    session.step().unwrap();
    assert_eq!(session.step().unwrap(), StepOutcome::AwaitingInput);
    session.set_switches(1);
    assert_eq!(session.snapshot().unwrap().status, Status::AwaitingInput);
    session.push_input("4\n").unwrap();
    assert_eq!(session.snapshot().unwrap().status, Status::Ready);
}

#[test]
fn display_is_rgba_and_writing_the_switches_is_a_shown_fault() {
    let mut session = Session::new();
    session.set_switches(0x0042);
    assert!(session.assemble(MIRROR).unwrap().ok);
    steps(&mut session, 8);
    let map = Session::device_map();
    let display = session.display().unwrap();
    assert_eq!(
        display.len(),
        (map.display_width * map.display_height * 4) as usize
    );
    // 0x42 << 16 es el byte del rojo en 0x00RRGGBB.
    assert_eq!(display[..4], [0x42, 0x00, 0x00, 0xff]);
    assert!(display[4..].chunks(4).all(|pixel| pixel == [0, 0, 0, 0xff]));

    assert!(
        session
            .assemble("li t0, 0xffff0004\nsw zero, 0(t0)\n")
            .unwrap()
            .ok
    );
    session.run(100).unwrap();
    let halt = session.snapshot().unwrap().halt.unwrap();
    assert_eq!(halt.line, Some(2));
    assert_eq!(
        halt.message,
        "no se puede escribir en 0xffff0004: los interruptores son de solo lectura"
    );
}
