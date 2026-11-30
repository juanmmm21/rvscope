//! La orden `run` probada como la usa alguien desde la terminal: binario, stdin y código de
//! salida.

#![allow(clippy::unwrap_used)]

use std::io::Write;
use std::path::PathBuf;
use std::process::{Command, Output, Stdio};

/// Escribe `source` en un fichero temporal propio del test y ejecuta `rvscope run` sobre él.
fn rvscope_run(name: &str, source: &str, stdin: &str, extra: &[&str]) -> Output {
    let path: PathBuf =
        std::env::temp_dir().join(format!("rvscope-cli-{}-{name}.s", std::process::id()));
    std::fs::write(&path, source).unwrap();
    let mut child = Command::new(env!("CARGO_BIN_EXE_rvscope"))
        .arg("run")
        .arg(&path)
        .args(extra)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    child
        .stdin
        .take()
        .unwrap()
        .write_all(stdin.as_bytes())
        .unwrap();
    let output = child.wait_with_output().unwrap();
    std::fs::remove_file(&path).unwrap();
    output
}

const SUM: &str = "# suma los enteros leídos hasta un 0
        li s0, 0
loop:   li a7, 5
        ecall
        beqz a0, done
        add s0, s0, a0
        j loop
done:   mv a0, s0
        li a7, 1
        ecall
        li a0, 10
        li a7, 11
        ecall
        li a0, 0
        li a7, 10
        ecall
";

#[test]
fn program_output_goes_to_stdout_and_report_to_stderr() {
    let output = rvscope_run("sum", SUM, "4\n5\n-2\n0\n", &[]);
    assert_eq!(String::from_utf8_lossy(&output.stdout), "7\n");
    let report = String::from_utf8_lossy(&output.stderr);
    assert!(report.contains("parada en la línea 16"), "{report}");
    assert!(report.contains("  s0 0x00000007"), "{report}");
    assert_eq!(output.status.code(), Some(0));
}

#[test]
fn exit_code_comes_from_the_program() {
    let output = rvscope_run("code", "li a0, 42\nli a7, 93\necall\n", "", &[]);
    assert_eq!(output.status.code(), Some(42));
}

#[test]
fn assembly_errors_show_line_and_column() {
    let output = rvscope_run("bad", "nop\naddi a0, a9, 1\n", "", &[]);
    let report = String::from_utf8_lossy(&output.stderr);
    assert!(report.contains("bad.s:2:"), "{report}");
    assert_eq!(output.status.code(), Some(1));
}

#[test]
fn trace_and_cycle_limit() {
    let output = rvscope_run(
        "spin",
        "loop: j loop\n",
        "",
        &["--trace", "--max-cycles", "3"],
    );
    let report = String::from_utf8_lossy(&output.stderr);
    assert_eq!(
        report.lines().filter(|line| line.contains("jal")).count(),
        3,
        "{report}"
    );
    assert!(report.contains("sin terminar tras 3 ciclos"), "{report}");
    assert_eq!(output.status.code(), Some(1));
}

#[test]
fn bad_options_print_usage() {
    let output = rvscope_run("usage", "nop\n", "", &["--rapido"]);
    assert_eq!(output.status.code(), Some(2));
    assert!(String::from_utf8_lossy(&output.stderr).contains("opción desconocida"));
}

#[test]
fn the_pipeline_without_hazard_detection_reads_stale_values() {
    let source = "li a0, 5\naddi a0, a0, 1\nli a7, 93\necall\n";
    let single = rvscope_run("hazard-single", source, "", &[]);
    assert_eq!(single.status.code(), Some(6));
    let pipelined = rvscope_run(
        "hazard-pipe",
        source,
        "",
        &["--cpu", "5-etapas-sin-riesgos"],
    );
    // addi lee a0 antes de que li lo escriba: 0 + 1.
    assert_eq!(pipelined.status.code(), Some(1));
    let report = String::from_utf8_lossy(&pipelined.stderr);
    assert!(report.contains("instrucciones: 4"), "{report}");
}

#[test]
fn the_report_explains_the_extra_cycles() {
    let source = "li a0, 5\naddi a1, a0, 1\nli a7, 10\necall\n";
    let single = rvscope_run("timing-single", source, "", &[]);
    let report = String::from_utf8_lossy(&single.stderr);
    assert!(report.contains("CPI: 1.00\n"), "{report}");
    let stalling = rvscope_run("timing-stall", source, "", &["--cpu", "5-etapas-burbujas"]);
    let report = String::from_utf8_lossy(&stalling.stderr);
    assert!(report.contains("burbujas: 2  vaciadas: 0"), "{report}");
    let dual = rvscope_run("timing-dual", source, "", &["--cpu", "2-vias"]);
    let report = String::from_utf8_lossy(&dual.stderr);
    assert!(report.contains("ciclos con dos emitidas: "), "{report}");
}

#[test]
fn rv64_runs_from_the_terminal_with_64_bit_registers() {
    let source = "li a0, 1\nslli a0, a0, 40\nli a7, 1\necall\nli a0, 0\nli a7, 93\necall\n";
    let output = rvscope_run("rv64", source, "", &["--isa", "rv64im", "--trace"]);
    assert_eq!(String::from_utf8_lossy(&output.stdout), "1099511627776");
    let report = String::from_utf8_lossy(&output.stderr);
    assert!(report.contains("a0 = 0x0000010000000000"), "{report}");
    assert!(report.contains("  a0 0x0000000000000000"), "{report}");
    assert!(report.contains("pc: 0x000000000000001c"), "{report}");
    assert_eq!(output.status.code(), Some(0));
    // En RV32 no se puede desplazar 40 bits: es un error de ensamblado en su línea.
    let rv32 = rvscope_run("rv32", source, "", &[]);
    assert!(String::from_utf8_lossy(&rv32.stderr).contains("rv32.s:2:"));
    assert_eq!(rv32.status.code(), Some(1));
}
