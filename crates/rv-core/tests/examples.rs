//! Los ejemplos de `examples/` que carga la web: cada uno ensambla, llega a su salida en todos
//! los modelos equivalentes con el mismo estado final y hace lo que promete su comentario
//! (la caché acierta por filas y falla por columnas, sin riesgos el resultado sale mal...).

#![allow(clippy::unwrap_used)]

use std::collections::BTreeSet;
use std::fs;
use std::path::PathBuf;

use rv_asm::{Layout, Program, assemble, assemble_with_isa};
use rv_core::{
    ArchState, CacheConfig, CacheSystem, DISPLAY_ADDRESS, DISPLAY_WIDTH, Machine, Model, Processor,
    RunOutcome, Trap, devices_state,
};
use rv_isa::Isa;

/// Tope generoso: el ejemplo más largo (la caché) no llega a 20 000 ciclos con burbujas.
const MAX_CYCLES: u64 = 200_000;

/// Cómo se le da la entrada a cada ejemplo y qué tiene que imprimir.
struct Expectation {
    file: &'static str,
    /// La que elige la web al cargarlo (`isa` en `web/src/examples/catalog.ts`).
    isa: Isa,
    input: &'static [&'static str],
    output: &'static str,
}

/// Todos menos los periféricos, que necesitan mover interruptores a mitad de ejecución.
const EXPECTATIONS: &[Expectation] = &[
    Expectation {
        file: "bucles.s",
        isa: Isa::RV32IM,
        input: &[],
        output: "41\n5 4 3 2 1 ",
    },
    Expectation {
        file: "factorial.s",
        isa: Isa::RV32IM,
        input: &[],
        output: "",
    },
    Expectation {
        file: "consola.s",
        isa: Isa::RV32IM,
        input: &["10\n"],
        output: "n = 1 + 2 + ... + n = 55",
    },
    Expectation {
        file: "riesgos.s",
        isa: Isa::RV32IM,
        input: &[],
        output: "22",
    },
    Expectation {
        file: "cache.s",
        isa: Isa::RV32IM,
        input: &[],
        output: "32640",
    },
    Expectation {
        file: "comprimidas.s",
        isa: Isa::RV32IMC,
        input: &[],
        output: "41\n82",
    },
    Expectation {
        file: "rv64.s",
        isa: Isa::RV64IM,
        input: &[],
        output: "2880067194370816120\n0x27f80ddaa1ba7878\n-1581614984\n2713352312",
    },
];

const DEVICES_FILE: &str = "perifericos.s";

fn examples_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../examples")
}

fn source(file: &str) -> String {
    fs::read_to_string(examples_dir().join(file)).unwrap()
}

fn program(source: &str) -> Program {
    assemble(source).unwrap_or_else(|errors| panic!("{errors:?}"))
}

fn equivalent_models() -> impl Iterator<Item = Model> {
    Model::ALL.into_iter().filter(|model| model.is_equivalent())
}

/// Ejecuta hasta la parada dando la entrada por trozos y pasando lo retirado por las cachés.
fn run_to_halt(machine: &mut Machine, input: &[&str], caches: &mut CacheSystem) -> Trap {
    let mut pending = input.iter();
    for _ in 0..MAX_CYCLES {
        if let Some(halt) = machine.halt() {
            return halt.trap;
        }
        let retired = machine.step();
        caches.observe(&retired);
        if machine.awaiting_input() {
            match pending.next() {
                Some(chunk) => machine.console_mut().push_input(chunk),
                None => machine.console_mut().close_input(),
            }
        }
    }
    panic!("{} no ha terminado en {MAX_CYCLES} ciclos", machine.name());
}

fn program_with(source: &str, isa: Isa) -> Program {
    assemble_with_isa(source, Layout::default(), isa).unwrap_or_else(|errors| panic!("{errors:?}"))
}

fn final_state(model: Model, source: &str, isa: Isa, input: &[&str]) -> (Trap, ArchState) {
    let mut machine = model.boot(&program_with(source, isa)).unwrap();
    let trap = run_to_halt(&mut machine, input, &mut CacheSystem::default());
    (trap, machine.state().clone())
}

#[test]
fn every_example_has_a_test() {
    let on_disk: BTreeSet<String> = fs::read_dir(examples_dir())
        .unwrap()
        .map(|entry| entry.unwrap().file_name().into_string().unwrap())
        .filter(|name| name.ends_with(".s"))
        .collect();
    let tested: BTreeSet<String> = EXPECTATIONS
        .iter()
        .map(|expectation| expectation.file)
        .chain([DEVICES_FILE])
        .map(String::from)
        .collect();
    assert_eq!(on_disk, tested);
}

#[test]
fn every_example_exits_the_same_in_every_equivalent_model() {
    for expectation in EXPECTATIONS {
        let source = source(expectation.file);
        let (reference_trap, reference) = final_state(
            Model::SingleCycle,
            &source,
            expectation.isa,
            expectation.input,
        );
        assert_eq!(
            reference_trap,
            Trap::Exited { code: 0 },
            "{}",
            expectation.file
        );
        assert_eq!(
            reference.console.output_text(),
            expectation.output,
            "{}",
            expectation.file
        );
        for model in equivalent_models() {
            let (trap, state) = final_state(model, &source, expectation.isa, expectation.input);
            assert_eq!(
                trap,
                reference_trap,
                "{} en {}",
                expectation.file,
                model.id()
            );
            assert!(
                state == reference,
                "{} acaba distinto en {}",
                expectation.file,
                model.id()
            );
        }
    }
}

// Sin C no ensambla: la web tiene que cambiar la ISA al cargarlo, y el ejemplo de verdad usa
// instrucciones de 2 bytes (y alguna de 32 bits en una dirección que no es múltiplo de 4).
#[test]
fn compressed_example_needs_extension_c() {
    let source = source("comprimidas.s");
    assert!(assemble(&source).is_err());
    let program = program_with(&source, Isa::RV32IMC);
    let compressed = program
        .listing
        .iter()
        .filter(|entry| entry.compressed.is_some())
        .count();
    assert!(compressed >= 20, "{compressed}");
    assert!(
        program
            .listing
            .iter()
            .any(|entry| entry.compressed.is_none() && entry.address % 4 == 2)
    );
}

// En RV32 no ensambla (la web pasa a RV64IM al cargarlo), y lo que deja en la tabla son dobles
// palabras de verdad: fib(90) ocupa los 8 bytes y su mitad alta no es cero.
#[test]
fn rv64_example_needs_rv64_and_fills_double_words() {
    let source = source("rv64.s");
    assert!(assemble(&source).is_err());
    let program = program_with(&source, Isa::RV64IM);
    let table = *program.labels.get("tabla").unwrap();
    let mut machine = Model::SingleCycle.boot(&program).unwrap();
    assert_eq!(
        run_to_halt(&mut machine, &[], &mut CacheSystem::default()),
        Trap::Exited { code: 0 }
    );
    let memory = &machine.state().memory;
    let entry = |index: u32| {
        let bytes: [u8; 8] = memory.peek(table + index * 8, 8).try_into().unwrap();
        u64::from_le_bytes(bytes)
    };
    assert_eq!(entry(47), 2_971_215_073);
    assert_eq!(entry(90), 2_880_067_194_370_816_120);
    assert!(entry(90) >> 32 != 0);
    assert!((2..=90).all(|i| entry(i) == entry(i - 1) + entry(i - 2)));
}

#[test]
fn hazards_example_goes_wrong_without_hazard_detection() {
    let (trap, state) = final_state(
        Model::FiveStageNoHazards,
        &source("riesgos.s"),
        Isa::RV32IM,
        &[],
    );
    assert_eq!(trap, Trap::Exited { code: 0 });
    assert_eq!(state.console.output_text(), "-1");
}

/// Tasa de aciertos de la caché de datos inicial al recorrer la matriz con estos pasos.
fn data_hit_rate(step: u32, jump: u32) -> f64 {
    let source = source("cache.s")
        .replace(".equ  PASO, 4 ", &format!(".equ  PASO, {step} "))
        .replace(".equ  SALTO, 64 ", &format!(".equ  SALTO, {jump} "));
    let mut machine = Model::SingleCycle.boot(&program(&source)).unwrap();
    let mut caches = CacheSystem::new(None, Some(CacheConfig::default())).unwrap();
    assert_eq!(
        run_to_halt(&mut machine, &[], &mut caches),
        Trap::Exited { code: 0 }
    );
    assert_eq!(machine.state().console.output_text(), "32640");
    let stats = *caches.data.unwrap().stats();
    assert_eq!(stats.accesses(), 512);
    stats.hit_rate().unwrap()
}

#[test]
fn cache_example_hits_by_rows_and_misses_by_columns() {
    assert_eq!(data_hit_rate(4, 64), 0.75);
    assert_eq!(data_hit_rate(64, 4), 0.0);
}

fn pixel(state: &ArchState, x: u32, y: u32) -> u32 {
    let address = DISPLAY_ADDRESS + (y * DISPLAY_WIDTH + x) * 4;
    let bytes: [u8; 4] = state.memory.peek(address, 4).try_into().unwrap();
    u32::from_le_bytes(bytes)
}

const ON: u32 = 0x00c4_f27e;
const OFF: u32 = 0x0020_2020;

#[test]
fn devices_example_follows_the_switches_until_switch_fifteen() {
    let source = source(DEVICES_FILE);
    let mut finals = Vec::new();
    for model in equivalent_models() {
        let mut machine = model.boot(&program(&source)).unwrap();
        // Con todo abajo se queda esperando y pinta las 15 barras apagadas.
        assert_eq!(
            machine.run(20_000),
            RunOutcome::CycleLimit,
            "{}",
            model.id()
        );
        assert_eq!(devices_state(&machine.state().memory).leds, 0);
        assert_eq!(pixel(machine.state(), 0, 8), OFF, "{}", model.id());

        machine.set_switches(0b101);
        assert_eq!(
            machine.run(20_000),
            RunOutcome::CycleLimit,
            "{}",
            model.id()
        );
        let state = machine.state();
        assert_eq!(devices_state(&state.memory).leds, 0b101, "{}", model.id());
        for (x, colour) in [(0, ON), (1, ON), (2, OFF), (3, OFF), (4, ON), (5, ON)] {
            for y in [8, 23] {
                assert_eq!(pixel(state, x, y), colour, "{} ({x}, {y})", model.id());
            }
        }
        assert_eq!(pixel(state, 0, 7), 0, "{}: fuera de la barra", model.id());
        assert_eq!(pixel(state, 0, 24), 0, "{}: fuera de la barra", model.id());

        machine.set_switches(0x8005);
        assert!(matches!(machine.run(1_000), RunOutcome::Halted(_)));
        assert_eq!(machine.halt().unwrap().trap, Trap::Exited { code: 0 });
        assert_eq!(devices_state(&machine.state().memory).leds, 0x8005);
        finals.push(machine.state().memory.clone());
    }
    assert!(finals.windows(2).all(|pair| pair[0] == pair[1]));
}
