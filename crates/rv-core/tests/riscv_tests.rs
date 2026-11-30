//! Conformidad con los riscv-tests oficiales: rv32ui, rv32um y, con la extensión C, rv32uc, y
//! sus versiones de 64 bits rv64ui, rv64um y rv64uc.
//!
//! Los `.s` de `tests/riscv-tests` son los tests del repositorio oficial ya preprocesados por
//! `scripts/vendor-riscv-tests.sh`, con un entorno propio que termina con la llamada al
//! sistema de salida: código 0 si todos los casos pasan y el número del caso que falla si no.
//! Cada modelo de procesador nuevo se añade a `MODELS` y tiene que pasar los mismos tests y
//! acabar en el mismo estado que el de un ciclo, retirando las mismas instrucciones en el mismo
//! orden y con los mismos efectos.

#![allow(clippy::unwrap_used)]

use std::fs;
use std::path::{Path, PathBuf};

use rv_asm::{Layout, Program, assemble_with_isa};
use rv_core::{ArchState, DualIssue, FiveStage, Hazards, Processor, Retired, SingleCycle, Trap};
use rv_isa::{Base, Isa};

/// El entorno oficial sitúa el código en 0x80000000; `auipc.S` depende de que una dirección
/// 10000 bytes por debajo del código siga siendo válida.
const LAYOUT: Layout = Layout {
    text_base: 0x8000_0000,
    data_base: 0x1000_0000,
};

/// En RV64 el mapa es la extensión de signo del de 32 bits (ADR 0007): 0x80000000 sería
/// 0xFFFFFFFF80000000, a más de 2 GiB de los datos para `auipc`. El código va por debajo, con
/// sitio de sobra para que `auipc.S` apunte 10000 bytes antes.
const LAYOUT64: Layout = Layout {
    text_base: 0x0040_0000,
    data_base: 0x1000_0000,
};

fn layout(isa: Isa) -> Layout {
    match isa.base {
        Base::Rv32 => LAYOUT,
        Base::Rv64 => LAYOUT64,
    }
}

/// Ningún test pasa de unos pocos miles de ciclos; el tope solo evita colgarse.
const MAX_CYCLES: u64 = 1_000_000;

type Factory = fn(&Program) -> Box<dyn Processor>;

const MODELS: [(&str, Factory); 4] = [
    ("un ciclo", |program| {
        Box::new(SingleCycle::new(program).unwrap())
    }),
    ("5 etapas con burbujas", |program| {
        Box::new(FiveStage::new(program, Hazards::Stall).unwrap())
    }),
    ("5 etapas con forwarding", |program| {
        Box::new(FiveStage::new(program, Hazards::Forward).unwrap())
    }),
    ("doble emisión", |program| {
        Box::new(DualIssue::new(program).unwrap())
    }),
];

fn sources(suite: &str) -> Vec<PathBuf> {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("tests/riscv-tests")
        .join(suite);
    let mut files: Vec<PathBuf> = fs::read_dir(&dir)
        .unwrap()
        .map(|entry| entry.unwrap().path())
        .filter(|path| path.extension().is_some_and(|ext| ext == "s"))
        .collect();
    files.sort();
    files
}

/// Lo que un modelo deja al terminar un test: su estado y todo lo que ha retirado.
#[derive(Debug)]
struct Finished {
    state: ArchState,
    retired: Vec<Retired>,
}

/// Ejecuta un test en un modelo y devuelve cómo acaba, o por qué falló.
fn run(path: &Path, isa: Isa, factory: Factory) -> Result<Finished, String> {
    let source = fs::read_to_string(path).unwrap();
    let program = assemble_with_isa(&source, layout(isa), isa).map_err(|errors| {
        let shown: Vec<String> = errors.iter().take(3).map(ToString::to_string).collect();
        format!("no ensambla: {}", shown.join(" | "))
    })?;
    let mut processor = factory(&program);
    let mut retired = Vec::new();
    for _ in 0..MAX_CYCLES {
        if let Some(halt) = processor.halt() {
            return match halt.trap {
                Trap::Exited { code: 0 } => Ok(Finished {
                    state: processor.state().clone(),
                    retired,
                }),
                Trap::Exited { code } => Err(format!("falla el caso {code}")),
                other => Err(format!("se para en 0x{:08x}: {other}", halt.pc)),
            };
        }
        retired.extend(processor.step());
        if processor.awaiting_input() {
            return Err("espera entrada".to_owned());
        }
    }
    Err(format!("no termina en {MAX_CYCLES} ciclos"))
}

fn check_suite(suite: &str, isa: Isa, expected_tests: usize) {
    let files = sources(suite);
    assert_eq!(
        files.len(),
        expected_tests,
        "faltan o sobran tests en {suite}: {files:?}"
    );
    let mut failures = Vec::new();
    for path in &files {
        let name = path.file_stem().unwrap().to_string_lossy();
        let mut reference: Option<Finished> = None;
        for (model, factory) in MODELS {
            match run(path, isa, factory) {
                Ok(finished) => match &reference {
                    None => reference = Some(finished),
                    Some(expected) if expected.retired != finished.retired => {
                        failures.push(format!(
                            "{suite}/{name} ({model}): retira algo distinto que el de un ciclo"
                        ))
                    }
                    Some(expected) if expected.state != finished.state => failures.push(format!(
                        "{suite}/{name} ({model}): estado final distinto del de un ciclo"
                    )),
                    Some(_) => {}
                },
                Err(reason) => failures.push(format!("{suite}/{name} ({model}): {reason}")),
            }
        }
    }
    assert!(failures.is_empty(), "riscv-tests:\n{}", failures.join("\n"));
}

#[test]
fn rv32ui() {
    // Los 42 oficiales menos fence_i (Zifencei) y ma_data (accesos desalineados).
    check_suite("rv32ui", Isa::RV32IM, 40);
}

#[test]
fn rv32um() {
    check_suite("rv32um", Isa::RV32IM, 8);
}

#[test]
fn rv32uc() {
    // rvc.S, con sus datos sacados del código a `.data` al vendorizarlo (ADR 0007).
    check_suite("rv32uc", Isa::RV32IMC, 1);
    // Que pase no basta: tiene que haber ejecutado comprimidas y la `addi` del caso 2, que
    // empieza 2 bytes antes del final de una página de 4 KiB.
    let path = &sources("rv32uc")[0];
    let finished = run(path, Isa::RV32IMC, MODELS[0].1).unwrap();
    let compressed = finished
        .retired
        .iter()
        .filter(|retired| retired.compressed.is_some())
        .count();
    assert!(compressed >= 30, "solo {compressed} comprimidas");
    assert!(
        finished
            .retired
            .iter()
            .any(|retired| retired.compressed.is_none() && retired.pc % 4096 == 4094),
        "ninguna instrucción de 4 bytes cruza una página"
    );
}

#[test]
fn rv64ui() {
    // Los 54 oficiales menos fence_i y ma_data, como en RV32.
    check_suite("rv64ui", Isa::RV64IM, 52);
}

#[test]
fn rv64um() {
    check_suite("rv64um", Isa::RV64IM, 13);
}

#[test]
fn rv64uc() {
    check_suite("rv64uc", Isa::RV64IMC, 1);
    let path = &sources("rv64uc")[0];
    let finished = run(path, Isa::RV64IMC, MODELS[0].1).unwrap();
    let rv64_only = finished
        .retired
        .iter()
        .filter_map(|retired| retired.compressed)
        .filter(|compressed| compressed.spec().bases == rv_isa::CBases::Rv64Only)
        .count();
    assert!(rv64_only >= 5, "solo {rv64_only} comprimidas de RV64");
}

#[test]
fn a_failing_case_is_reported() {
    // Comprueba el propio entorno: si un caso falla, la salida lleva su número.
    let dir = std::env::temp_dir().join("rvscope-riscv-tests-env");
    fs::create_dir_all(&dir).unwrap();
    let path = dir.join("fail.s");
    fs::write(
        &path,
        "_start: test_2: li gp, 2; li a0, 1; li x7, 2; bne a0, x7, fail\n\
         bne x0, gp, pass\n\
         fail: mv a0, gp; li a7, 93; ecall\n\
         pass: li a0, 0; li a7, 93; ecall\n",
    )
    .unwrap();
    assert_eq!(
        run(&path, Isa::RV32IM, MODELS[0].1).unwrap_err(),
        "falla el caso 2".to_owned()
    );
}
