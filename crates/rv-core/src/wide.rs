//! Serialización de los valores de la máquina (registros, `pc`, direcciones, datos y cables).
//!
//! Se serializan como `u128` para que el formato elija una representación entera exacta: el de
//! wasm los entrega como `BigInt`, porque un `number` de JavaScript no guarda 64 bits y la web
//! nunca debe redondear un registro ni una dirección (ADR 0007, punto 9). Los contadores (ciclos,
//! aciertos…) no pasan por aquí: siguen siendo números corrientes.
//!
//! Se usan con `#[serde(serialize_with = "crate::wide::value")]` y sus variantes.

use serde::Serializer;
use serde::ser::SerializeTuple;

/// Un valor de la máquina.
pub fn value<S: Serializer>(value: &u64, serializer: S) -> Result<S::Ok, S::Error> {
    serializer.serialize_u128(u128::from(*value))
}

/// Un valor de la máquina que puede faltar.
pub fn option<S: Serializer>(value: &Option<u64>, serializer: S) -> Result<S::Ok, S::Error> {
    match value {
        Some(value) => serializer.serialize_u128(u128::from(*value)),
        None => serializer.serialize_none(),
    }
}

/// El banco de registros, de `x0` a `x31`.
pub fn registers<S: Serializer>(values: &[u64; 32], serializer: S) -> Result<S::Ok, S::Error> {
    let mut tuple = serializer.serialize_tuple(values.len())?;
    for value in values {
        tuple.serialize_element(&u128::from(*value))?;
    }
    tuple.end()
}

#[cfg(test)]
mod tests {
    use crate::{AccessKind, DataAccess, Width};

    #[test]
    fn machine_values_keep_all_64_bits() {
        let access = DataAccess {
            kind: AccessKind::Load,
            address: 0xFFFF_FFFF_FFFF_0000,
            width: Width::Double,
            value: u64::MAX,
        };
        let json = serde_json::to_string(&access).unwrap();
        assert_eq!(
            json,
            r#"{"kind":"load","address":18446744073709486080,"width":"double","value":18446744073709551615}"#
        );
    }

    #[test]
    fn options_and_register_files_too() {
        #[derive(serde::Serialize)]
        struct Probe {
            #[serde(serialize_with = "super::option")]
            some: Option<u64>,
            #[serde(serialize_with = "super::option")]
            none: Option<u64>,
            #[serde(serialize_with = "super::registers")]
            registers: [u64; 32],
        }
        let mut registers = [0; 32];
        registers[31] = 1 << 63;
        let json = serde_json::to_string(&Probe {
            some: Some(1 << 53 | 1),
            none: None,
            registers,
        })
        .unwrap();
        assert!(json.starts_with(r#"{"some":9007199254740993,"none":null,"registers":[0,"#));
        assert!(json.ends_with(",9223372036854775808]}"));
    }
}
