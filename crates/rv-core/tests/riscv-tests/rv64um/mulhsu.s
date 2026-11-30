# riscv-tests rv64um/mulhsu.S (commit 1b3f8bd665d79e5985753a558dae4e3718e2edc8), preprocesado por
# scripts/vendor-riscv-tests.sh. Licencia BSD: ver LICENSE en esta carpeta.
.text
.text; .globl _start; _start:
  test_2: li gp, 2; li x11, ((0x00000000) & ((1 << (64 - 1) << 1) - 1)); li x12, ((0x00000000) & ((1 << (64 - 1) << 1) - 1)); mulhsu x14, x11, x12;; li x7, ((0x00000000) & ((1 << (64 - 1) << 1) - 1)); bne x14, x7, fail;;
  test_3: li gp, 3; li x11, ((0x00000001) & ((1 << (64 - 1) << 1) - 1)); li x12, ((0x00000001) & ((1 << (64 - 1) << 1) - 1)); mulhsu x14, x11, x12;; li x7, ((0x00000000) & ((1 << (64 - 1) << 1) - 1)); bne x14, x7, fail;;
  test_4: li gp, 4; li x11, ((0x00000003) & ((1 << (64 - 1) << 1) - 1)); li x12, ((0x00000007) & ((1 << (64 - 1) << 1) - 1)); mulhsu x14, x11, x12;; li x7, ((0x00000000) & ((1 << (64 - 1) << 1) - 1)); bne x14, x7, fail;;
  test_5: li gp, 5; li x11, ((0x0000000000000000) & ((1 << (64 - 1) << 1) - 1)); li x12, ((0xffffffffffff8000) & ((1 << (64 - 1) << 1) - 1)); mulhsu x14, x11, x12;; li x7, ((0x0000000000000000) & ((1 << (64 - 1) << 1) - 1)); bne x14, x7, fail;;
  test_6: li gp, 6; li x11, ((0xffffffff80000000) & ((1 << (64 - 1) << 1) - 1)); li x12, ((0x00000000) & ((1 << (64 - 1) << 1) - 1)); mulhsu x14, x11, x12;; li x7, ((0x0000000000000000) & ((1 << (64 - 1) << 1) - 1)); bne x14, x7, fail;;
  test_7: li gp, 7; li x11, ((0xffffffff80000000) & ((1 << (64 - 1) << 1) - 1)); li x12, ((0xffffffffffff8000) & ((1 << (64 - 1) << 1) - 1)); mulhsu x14, x11, x12;; li x7, ((0xffffffff80000000) & ((1 << (64 - 1) << 1) - 1)); bne x14, x7, fail;;
  test_8: li gp, 8; li x11, ((13<<32) & ((1 << (64 - 1) << 1) - 1)); li x12, ((11<<32) & ((1 << (64 - 1) << 1) - 1)); mulhsu x11, x11, x12;; li x7, ((143) & ((1 << (64 - 1) << 1) - 1)); bne x11, x7, fail;;
  test_9: li gp, 9; li x11, ((14<<32) & ((1 << (64 - 1) << 1) - 1)); li x12, ((11<<32) & ((1 << (64 - 1) << 1) - 1)); mulhsu x12, x11, x12;; li x7, ((154) & ((1 << (64 - 1) << 1) - 1)); bne x12, x7, fail;;
  test_10: li gp, 10; li x11, ((13<<32) & ((1 << (64 - 1) << 1) - 1)); mulhsu x11, x11, x11;; li x7, ((169) & ((1 << (64 - 1) << 1) - 1)); bne x11, x7, fail;;
  test_11: li gp, 11; li x4, 0; 1: li x1, ((13<<32) & ((1 << (64 - 1) << 1) - 1)); li x2, ((11<<32) & ((1 << (64 - 1) << 1) - 1)); mulhsu x14, x1, x2; addi x6, x14, 0; addi x4, x4, 1; li x5, 2; bne x4, x5, 1b; li x7, ((143) & ((1 << (64 - 1) << 1) - 1)); bne x6, x7, fail;;
  test_12: li gp, 12; li x4, 0; 1: li x1, ((14<<32) & ((1 << (64 - 1) << 1) - 1)); li x2, ((11<<32) & ((1 << (64 - 1) << 1) - 1)); mulhsu x14, x1, x2; nop; addi x6, x14, 0; addi x4, x4, 1; li x5, 2; bne x4, x5, 1b; li x7, ((154) & ((1 << (64 - 1) << 1) - 1)); bne x6, x7, fail;;
  test_13: li gp, 13; li x4, 0; 1: li x1, ((15<<32) & ((1 << (64 - 1) << 1) - 1)); li x2, ((11<<32) & ((1 << (64 - 1) << 1) - 1)); mulhsu x14, x1, x2; nop; nop; addi x6, x14, 0; addi x4, x4, 1; li x5, 2; bne x4, x5, 1b; li x7, ((165) & ((1 << (64 - 1) << 1) - 1)); bne x6, x7, fail;;
  test_14: li gp, 14; li x4, 0; 1: li x1, ((13<<32) & ((1 << (64 - 1) << 1) - 1)); li x2, ((11<<32) & ((1 << (64 - 1) << 1) - 1)); mulhsu x14, x1, x2; addi x4, x4, 1; li x5, 2; bne x4, x5, 1b; li x7, ((143) & ((1 << (64 - 1) << 1) - 1)); bne x14, x7, fail;;
  test_15: li gp, 15; li x4, 0; 1: li x1, ((14<<32) & ((1 << (64 - 1) << 1) - 1)); li x2, ((11<<32) & ((1 << (64 - 1) << 1) - 1)); nop; mulhsu x14, x1, x2; addi x4, x4, 1; li x5, 2; bne x4, x5, 1b; li x7, ((154) & ((1 << (64 - 1) << 1) - 1)); bne x14, x7, fail;;
  test_16: li gp, 16; li x4, 0; 1: li x1, ((15<<32) & ((1 << (64 - 1) << 1) - 1)); li x2, ((11<<32) & ((1 << (64 - 1) << 1) - 1)); nop; nop; mulhsu x14, x1, x2; addi x4, x4, 1; li x5, 2; bne x4, x5, 1b; li x7, ((165) & ((1 << (64 - 1) << 1) - 1)); bne x14, x7, fail;;
  test_17: li gp, 17; li x4, 0; 1: li x1, ((13<<32) & ((1 << (64 - 1) << 1) - 1)); nop; li x2, ((11<<32) & ((1 << (64 - 1) << 1) - 1)); mulhsu x14, x1, x2; addi x4, x4, 1; li x5, 2; bne x4, x5, 1b; li x7, ((143) & ((1 << (64 - 1) << 1) - 1)); bne x14, x7, fail;;
  test_18: li gp, 18; li x4, 0; 1: li x1, ((14<<32) & ((1 << (64 - 1) << 1) - 1)); nop; li x2, ((11<<32) & ((1 << (64 - 1) << 1) - 1)); nop; mulhsu x14, x1, x2; addi x4, x4, 1; li x5, 2; bne x4, x5, 1b; li x7, ((154) & ((1 << (64 - 1) << 1) - 1)); bne x14, x7, fail;;
  test_19: li gp, 19; li x4, 0; 1: li x1, ((15<<32) & ((1 << (64 - 1) << 1) - 1)); nop; nop; li x2, ((11<<32) & ((1 << (64 - 1) << 1) - 1)); mulhsu x14, x1, x2; addi x4, x4, 1; li x5, 2; bne x4, x5, 1b; li x7, ((165) & ((1 << (64 - 1) << 1) - 1)); bne x14, x7, fail;;
  test_20: li gp, 20; li x4, 0; 1: li x2, ((11<<32) & ((1 << (64 - 1) << 1) - 1)); li x1, ((13<<32) & ((1 << (64 - 1) << 1) - 1)); mulhsu x14, x1, x2; addi x4, x4, 1; li x5, 2; bne x4, x5, 1b; li x7, ((143) & ((1 << (64 - 1) << 1) - 1)); bne x14, x7, fail;;
  test_21: li gp, 21; li x4, 0; 1: li x2, ((11<<32) & ((1 << (64 - 1) << 1) - 1)); li x1, ((14<<32) & ((1 << (64 - 1) << 1) - 1)); nop; mulhsu x14, x1, x2; addi x4, x4, 1; li x5, 2; bne x4, x5, 1b; li x7, ((154) & ((1 << (64 - 1) << 1) - 1)); bne x14, x7, fail;;
  test_22: li gp, 22; li x4, 0; 1: li x2, ((11<<32) & ((1 << (64 - 1) << 1) - 1)); li x1, ((15<<32) & ((1 << (64 - 1) << 1) - 1)); nop; nop; mulhsu x14, x1, x2; addi x4, x4, 1; li x5, 2; bne x4, x5, 1b; li x7, ((165) & ((1 << (64 - 1) << 1) - 1)); bne x14, x7, fail;;
  test_23: li gp, 23; li x4, 0; 1: li x2, ((11<<32) & ((1 << (64 - 1) << 1) - 1)); nop; li x1, ((13<<32) & ((1 << (64 - 1) << 1) - 1)); mulhsu x14, x1, x2; addi x4, x4, 1; li x5, 2; bne x4, x5, 1b; li x7, ((143) & ((1 << (64 - 1) << 1) - 1)); bne x14, x7, fail;;
  test_24: li gp, 24; li x4, 0; 1: li x2, ((11<<32) & ((1 << (64 - 1) << 1) - 1)); nop; li x1, ((14<<32) & ((1 << (64 - 1) << 1) - 1)); nop; mulhsu x14, x1, x2; addi x4, x4, 1; li x5, 2; bne x4, x5, 1b; li x7, ((154) & ((1 << (64 - 1) << 1) - 1)); bne x14, x7, fail;;
  test_25: li gp, 25; li x4, 0; 1: li x2, ((11<<32) & ((1 << (64 - 1) << 1) - 1)); nop; nop; li x1, ((15<<32) & ((1 << (64 - 1) << 1) - 1)); mulhsu x14, x1, x2; addi x4, x4, 1; li x5, 2; bne x4, x5, 1b; li x7, ((165) & ((1 << (64 - 1) << 1) - 1)); bne x14, x7, fail;;
  test_26: li gp, 26; li x1, ((31<<32) & ((1 << (64 - 1) << 1) - 1)); mulhsu x2, x0, x1;; li x7, ((0) & ((1 << (64 - 1) << 1) - 1)); bne x2, x7, fail;;
  test_27: li gp, 27; li x1, ((32<<32) & ((1 << (64 - 1) << 1) - 1)); mulhsu x2, x1, x0;; li x7, ((0) & ((1 << (64 - 1) << 1) - 1)); bne x2, x7, fail;;
  test_28: li gp, 28; mulhsu x1, x0, x0;; li x7, ((0) & ((1 << (64 - 1) << 1) - 1)); bne x1, x7, fail;;
  test_29: li gp, 29; li x1, ((33<<32) & ((1 << (64 - 1) << 1) - 1)); li x2, ((34<<32) & ((1 << (64 - 1) << 1) - 1)); mulhsu x0, x1, x2;; li x7, ((0) & ((1 << (64 - 1) << 1) - 1)); bne x0, x7, fail;;
  bne x0, gp, pass; fail: mv a0, gp; li a7, 93; ecall; pass: li a0, 0; li a7, 93; ecall
  .data
.data
