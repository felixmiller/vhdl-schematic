-- Testbench: each operation with a few operands
library ieee;
use ieee.std_logic_1164.all;

entity alu_tb is
end entity;

architecture sim of alu_tb is
  signal a, b, y : std_logic_vector(3 downto 0);
  signal op      : std_logic_vector(1 downto 0);
  signal zero    : std_logic;

  procedure check(signal a_s, b_s : out std_logic_vector(3 downto 0);
                  signal op_s     : out std_logic_vector(1 downto 0);
                  a_v, b_v        : std_logic_vector(3 downto 0);
                  op_v            : std_logic_vector(1 downto 0);
                  expected        : std_logic_vector(3 downto 0);
                  signal y_s      : in std_logic_vector(3 downto 0)) is
  begin
    a_s <= a_v; b_s <= b_v; op_s <= op_v;
    wait for 10 ns;
    assert y_s = expected
      report "op " & to_string(op_v) & ": got " & to_string(y_s) & ", expected " & to_string(expected)
      severity error;
  end procedure;
begin
  dut : entity work.alu port map (a => a, b => b, op => op, y => y, zero => zero);

  process
  begin
    check(a, b, op, "0011", "0101", "00", "1000", y);  -- 3 + 5 = 8
    check(a, b, op, "1111", "0001", "00", "0000", y);  -- 15 + 1 = 0 (carry lost)
    check(a, b, op, "0101", "0011", "01", "0010", y);  -- 5 - 3 = 2
    check(a, b, op, "0011", "0101", "01", "1110", y);  -- 3 - 5 = -2
    check(a, b, op, "1100", "1010", "10", "1000", y);  -- and
    check(a, b, op, "1100", "1010", "11", "1110", y);  -- or
    check(a, b, op, "0110", "0110", "01", "0000", y);  -- zero flag
    assert zero = '1' report "zero flag should be set" severity error;
    report "done";
    std.env.finish;
  end process;
end architecture;
