# Riesgos de datos: instrucciones que usan resultados recién calculados.
# Elige un procesador de 5 etapas y sigue la tabla del pipeline paso a paso: con forwarding
# solo espera la carga-uso; con burbujas, cada dependencia espera a que el valor se escriba;
# sin detección de riesgos se leen valores viejos y sale -1 en vez de 22.
        .data
datos:  .word 5, 12

        .text
main:
        # datos está al principio de .data (0x10000000): basta con lui, una sola instrucción.
        # Con la, que son dos dependientes, el modelo sin riesgos fallaría ya aquí.
        lui   s0, %hi(datos)
        # De ALU a ALU: el valor aún no está en el banco de registros.
        li    t0, 3
        addi  t1, t0, 4         # t0 de la instrucción anterior
        add   t2, t1, t0        # t1 de la anterior y t0 de dos antes
        # Carga-uso: el dato sale de memoria demasiado tarde incluso con forwarding.
        lw    t3, 0(s0)
        add   t4, t3, t2        # una burbuja que no se puede evitar
        # Guardar y volver a leer la misma dirección.
        sw    t4, 4(s0)
        lw    t5, 4(s0)
        # Un salto que decide con una carga recién hecha.
        lw    t6, 0(s0)
        beq   t6, t3, iguales
        li    a0, -1            # solo se llega aquí si algo se leyó mal
        j     fin
iguales:
        add   a0, t5, t1        # (5 + 10) + 7 = 22
fin:
        li    a7, 1
        ecall
        li    a7, 10
        ecall
