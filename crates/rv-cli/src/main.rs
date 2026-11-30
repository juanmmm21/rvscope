//! Línea de comandos de rvscope.

mod run;

use std::fs;
use std::io;
use std::process::ExitCode;

use rv_asm::{Layout, Program, assemble_with_isa};
use rv_isa::{Group, INSTRUCTIONS, Isa, PSEUDO_INSTRUCTIONS, RegisterStyle};

use run::{RunOptions, describe, run_program, word_hex};
use rv_core::Model;

const USAGE: &str = "uso: rvscope <orden>

órdenes:
  asm <fichero.s> [--isa <isa>]
                    ensambla y muestra el listado (dirección, palabra, instrucción, línea)
  run <fichero.s> [opciones]
                    ejecuta el programa; lo que lee sale del stdin y lo que imprime va al
                    stdout; el motivo de la parada, los registros y la traza van al stderr
      --cpu <modelo>    un-ciclo (por defecto), 5-etapas-sin-riesgos (segmentado sin
                        forwarding ni detección de riesgos: lee valores viejos),
                        5-etapas-burbujas (segmentado que espera con burbujas en ID),
                        5-etapas-forwarding (adelanta resultados a EX; solo espera tras
                        una carga) o 2-vias (doble emisión en orden: hasta dos
                        instrucciones independientes por ciclo)
      --isa <isa>       rv32im (por defecto) o rv32imc, que añade las instrucciones
                        comprimidas de 16 bits (de momento solo con --cpu un-ciclo)
      --trace           muestra cada instrucción retirada y lo que cambia
      --max-cycles <n>  tope de ciclos (por defecto 10000000)
      --numeric         registros como x0..x31 en vez de sus nombres del ABI
  isa               lista las instrucciones y pseudoinstrucciones admitidas
  version           muestra la versión";

fn print_listing(program: &Program, source: &str) {
    let lines: Vec<&str> = source.lines().collect();
    for entry in &program.listing {
        let text = describe(
            &entry.instruction,
            entry.compressed.as_ref(),
            entry.address,
            RegisterStyle::Abi,
        );
        let original = lines.get(entry.line - 1).map_or("", |line| line.trim());
        println!(
            "{:08x}  {}  {text:<28} {:>4}: {original}",
            entry.address,
            word_hex(entry.word, entry.compressed.is_some()),
            entry.line
        );
    }
    if !program.data.bytes.is_empty() {
        println!(
            "\n.data: {} bytes desde 0x{:08x}",
            program.data.bytes.len(),
            program.data.base
        );
    }
}

/// Lee y ensambla `path` para `isa`; si falla, ya ha contado por qué en el stderr.
fn load(path: &str, isa: Isa) -> Option<(Program, String)> {
    let source = match fs::read_to_string(path) {
        Ok(source) => source,
        Err(error) => {
            eprintln!("rvscope: no se pudo leer {path}: {error}");
            return None;
        }
    };
    match assemble_with_isa(&source, Layout::default(), isa) {
        Ok(program) => Some((program, source)),
        Err(errors) => {
            for error in &errors {
                eprintln!("{path}:{}:{}: {}", error.line, error.column, error.message);
            }
            None
        }
    }
}

fn parse_isa(name: Option<&&str>) -> Result<Isa, String> {
    let name = name.ok_or("--isa necesita el nombre de una ISA (rv32im o rv32imc)")?;
    name.parse().map_err(|error| format!("--isa: {error}"))
}

/// Separa el fichero y la ISA de `asm`, en cualquier orden.
fn parse_asm_args<'a>(args: &[&'a str]) -> Result<(&'a str, Isa), String> {
    let mut isa = Isa::default();
    let mut path: Option<&str> = None;
    let mut rest = args.iter();
    while let Some(&arg) = rest.next() {
        match arg {
            "--isa" => isa = parse_isa(rest.next())?,
            flag if flag.starts_with("--") => return Err(format!("opción desconocida: {flag}")),
            file if path.is_none() => path = Some(file),
            extra => return Err(format!("sobra «{extra}»: asm ensambla un solo fichero")),
        }
    }
    path.map(|path| (path, isa))
        .ok_or_else(|| "falta el fichero que ensamblar".to_string())
}

fn run_asm(args: &[&str]) -> ExitCode {
    let (path, isa) = match parse_asm_args(args) {
        Ok(parsed) => parsed,
        Err(message) => {
            eprintln!("rvscope asm: {message}\n\n{USAGE}");
            return ExitCode::from(2);
        }
    };
    match load(path, isa) {
        Some((program, source)) => {
            print_listing(&program, &source);
            ExitCode::SUCCESS
        }
        None => ExitCode::FAILURE,
    }
}

/// Separa el fichero y las opciones de `run`, en cualquier orden.
fn parse_run_args<'a>(args: &[&'a str]) -> Result<(&'a str, RunOptions), String> {
    let mut options = RunOptions::default();
    let mut path: Option<&str> = None;
    let mut rest = args.iter();
    while let Some(&arg) = rest.next() {
        match arg {
            "--isa" => options.isa = parse_isa(rest.next())?,
            "--trace" => options.trace = true,
            "--numeric" => options.style = RegisterStyle::Numeric,
            "--cpu" => {
                let name = rest.next().ok_or("--cpu necesita el nombre de un modelo")?;
                options.model = Model::from_id(name).ok_or_else(|| {
                    let names: Vec<&str> = Model::ALL.iter().map(|model| model.id()).collect();
                    format!(
                        "--cpu: no hay un modelo «{name}» (hay {})",
                        names.join(", ")
                    )
                })?;
            }
            "--max-cycles" => {
                let value = rest
                    .next()
                    .ok_or("--max-cycles necesita un número de ciclos")?;
                options.max_cycles = value
                    .replace('_', "")
                    .parse()
                    .map_err(|_| format!("--max-cycles: «{value}» no es un número de ciclos"))?;
            }
            flag if flag.starts_with("--") => return Err(format!("opción desconocida: {flag}")),
            file if path.is_none() => path = Some(file),
            extra => return Err(format!("sobra «{extra}»: run ejecuta un solo fichero")),
        }
    }
    // Los segmentados aún buscan siempre 4 bytes alineados: con comprimidas darían una traza
    // que no es la de la ISA elegida.
    if options.isa.compressed && options.model != Model::SingleCycle {
        return Err(format!(
            "--isa {}: por ahora solo el modelo un-ciclo ejecuta instrucciones comprimidas",
            options.isa.name().to_ascii_lowercase()
        ));
    }
    path.map(|path| (path, options))
        .ok_or_else(|| "falta el fichero que ejecutar".to_string())
}

fn run_file(args: &[&str]) -> ExitCode {
    let (path, options) = match parse_run_args(args) {
        Ok(parsed) => parsed,
        Err(message) => {
            eprintln!("rvscope run: {message}\n\n{USAGE}");
            return ExitCode::from(2);
        }
    };
    let Some((program, _)) = load(path, options.isa) else {
        return ExitCode::FAILURE;
    };
    let stdin = io::stdin();
    let result = run_program(
        &program,
        &options,
        &mut stdin.lock(),
        &mut io::stdout().lock(),
        &mut io::stderr().lock(),
    );
    match result {
        Ok((ending, _)) => ExitCode::from(ending.exit_code()),
        Err(error) => {
            eprintln!("rvscope: {path}: {error}");
            ExitCode::FAILURE
        }
    }
}

fn print_isa() {
    for group in Group::ALL {
        println!("{}", group.title());
        for spec in INSTRUCTIONS.iter().filter(|spec| spec.group == group) {
            println!("  {:<24} {}", spec.syntax(), spec.summary);
        }
    }
    println!("Pseudoinstrucciones");
    for pseudo in &PSEUDO_INSTRUCTIONS {
        println!("  {:<24} {}", pseudo.syntax, pseudo.summary);
    }
}

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    match args
        .iter()
        .map(String::as_str)
        .collect::<Vec<_>>()
        .as_slice()
    {
        ["version" | "--version"] => {
            println!("rvscope {}", env!("CARGO_PKG_VERSION"));
            ExitCode::SUCCESS
        }
        ["asm", rest @ ..] => run_asm(rest),
        ["run", rest @ ..] => run_file(rest),
        ["isa"] => {
            print_isa();
            ExitCode::SUCCESS
        }
        _ => {
            eprintln!("{USAGE}");
            ExitCode::from(2)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn run_options_in_any_order() {
        let (path, options) =
            parse_run_args(&["--trace", "prog.s", "--max-cycles", "1_000", "--numeric"]).unwrap();
        assert_eq!(path, "prog.s");
        assert!(options.trace);
        assert_eq!(options.max_cycles, 1000);
        assert_eq!(options.style, RegisterStyle::Numeric);
        assert_eq!(options.model, Model::SingleCycle);
        let (_, options) = parse_run_args(&["--cpu", "5-etapas-sin-riesgos", "prog.s"]).unwrap();
        assert_eq!(options.model, Model::FiveStageNoHazards);
        let (_, options) = parse_run_args(&["--cpu", "5-etapas-burbujas", "prog.s"]).unwrap();
        assert_eq!(options.model, Model::FiveStageStalls);
        let (_, options) = parse_run_args(&["--cpu", "5-etapas-forwarding", "prog.s"]).unwrap();
        assert_eq!(options.model, Model::FiveStageForwarding);
        let (_, options) = parse_run_args(&["--cpu", "2-vias", "prog.s"]).unwrap();
        assert_eq!(options.model, Model::DualIssue);
    }

    #[test]
    fn run_args_are_checked() {
        assert!(parse_run_args(&[]).is_err());
        assert!(parse_run_args(&["a.s", "b.s"]).is_err());
        assert!(parse_run_args(&["a.s", "--max-cycles"]).is_err());
        assert!(parse_run_args(&["a.s", "--max-cycles", "mucho"]).is_err());
        assert!(parse_run_args(&["a.s", "--rapido"]).is_err());
        assert!(parse_run_args(&["a.s", "--cpu"]).is_err());
        assert!(parse_run_args(&["a.s", "--cpu", "turbo"]).is_err());
        assert_eq!(parse_run_args(&["a.s"]).unwrap().1, RunOptions::default());
    }

    #[test]
    fn isa_is_chosen_by_name() {
        let (_, options) = parse_run_args(&["a.s", "--isa", "RV32IMC"]).unwrap();
        assert_eq!(options.isa, Isa::RV32IMC);
        assert_eq!(parse_run_args(&["a.s"]).unwrap().1.isa, Isa::RV32IM);
        assert!(parse_run_args(&["a.s", "--isa"]).is_err());
        let unknown = parse_run_args(&["a.s", "--isa", "rv64gc"]).unwrap_err();
        assert!(unknown.contains("rv64gc"), "{unknown}");
        let pipelined = parse_run_args(&["a.s", "--isa", "rv32imc", "--cpu", "2-vias"]);
        assert!(pipelined.unwrap_err().contains("un-ciclo"));
        assert!(parse_run_args(&["a.s", "--isa", "rv32im", "--cpu", "2-vias"]).is_ok());

        assert_eq!(
            parse_asm_args(&["--isa", "rv32imc", "a.s"]),
            Ok(("a.s", Isa::RV32IMC))
        );
        assert_eq!(parse_asm_args(&["a.s"]), Ok(("a.s", Isa::RV32IM)));
        assert!(parse_asm_args(&[]).is_err());
        assert!(parse_asm_args(&["a.s", "b.s"]).is_err());
        assert!(parse_asm_args(&["a.s", "--trace"]).is_err());
    }

    #[test]
    fn compressed_words_are_four_digits_wide() {
        let source = "c.li a0, 5\naddi a0, a0, 1\n";
        let program = assemble_with_isa(source, Layout::default(), Isa::RV32IMC).unwrap();
        let words: Vec<String> = program
            .listing
            .iter()
            .map(|entry| word_hex(entry.word, entry.compressed.is_some()))
            .collect();
        assert_eq!(words, ["    4515", "00150513"]);
    }
}
