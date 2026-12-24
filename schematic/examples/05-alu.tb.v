// Testbench: each operation with a few operands
`timescale 1ns / 1ps
module alu_tb;
  reg  [3:0] a, b;
  reg  [1:0] op;
  wire [3:0] y;
  wire       zero;

  alu dut (.a(a), .b(b), .op(op), .y(y), .zero(zero));

  task check(input [3:0] a_v, b_v, input [1:0] op_v, input [3:0] expected);
    begin
      a = a_v; b = b_v; op = op_v;
      #10;
      if (y !== expected) $error("op %b: got %b, expected %b", op_v, y, expected);
    end
  endtask

  initial begin
    check(4'b0011, 4'b0101, 2'b00, 4'b1000);  // 3 + 5 = 8
    check(4'b1111, 4'b0001, 2'b00, 4'b0000);  // 15 + 1 = 0 (carry lost)
    check(4'b0101, 4'b0011, 2'b01, 4'b0010);  // 5 - 3 = 2
    check(4'b0011, 4'b0101, 2'b01, 4'b1110);  // 3 - 5 = -2
    check(4'b1100, 4'b1010, 2'b10, 4'b1000);  // and
    check(4'b1100, 4'b1010, 2'b11, 4'b1110);  // or
    check(4'b0110, 4'b0110, 2'b01, 4'b0000);  // zero flag
    if (zero !== 1'b1) $error("zero flag should be set");
    $info("done");
    $finish;
  end
endmodule
