// Verilog top: a VHDL entity (pwm) driven by a Verilog counter.
module top (input clk, output led);
  reg [27:0] slow = 0;
  always @(posedge clk) slow <= slow + 1;
  pwm u_pwm (.clk(clk), .duty(slow[27:20]), .q(led));
endmodule
