# Comprimidas: la suma de un vector con instrucciones de 2 bytes (necesita la ISA RV32IMC).
# Comprimidas y de 32 bits mezcladas: en el listado las direcciones avanzan de 2 en 2 o de 4 en 4,
# la ruta de datos suma +2 o +4 al PC y cada comprimida enseña la instrucción a la que equivale.
# Escribe la suma del vector (41) y su doble (82).
        .data
vector: .word 7, -2, 15, 4, 9, -6, 11, 3

        .text
main:
        la    a0, vector        # de 32 bits: auipc + addi
        c.li  a1, 8             # elementos
        c.jal suma              # llamada de 2 bytes: ra = pc + 2
        c.mv  s0, a0            # la suma, a salvo de las ecalls
        li    a7, 1             # imprimir entero (a0)
        ecall
        c.li  a0, 10            # salto de línea
        li    a7, 11            # imprimir carácter
        ecall
        c.slli s0, 1            # el doble
        c.mv  a0, s0
        li    a7, 1
        ecall
        li    a7, 10            # salir
        ecall

# suma(a0 = puntero, a1 = elementos) -> a0, con su marco de pila como cualquier función.
suma:
        c.addi16sp sp, -16      # el marco va de 16 en 16
        c.swsp ra, 12(sp)
        c.swsp s1, 8(sp)
        c.li  s1, 0             # suma
bucle:
        # c.beqz, c.lw y c.addi solo admiten de x8 a x15 (s0, s1, a0-a5) en sus campos de 3 bits
        c.beqz a1, fin
        c.lw  a2, 0(a0)
        c.add s1, a2
        c.addi a0, 4            # cada palabra ocupa 4 bytes
        c.addi a1, -1
        c.j   bucle
fin:
        c.mv  a0, s1
        c.lwsp s1, 8(sp)
        c.lwsp ra, 12(sp)
        c.addi16sp sp, 16
        c.jr  ra
