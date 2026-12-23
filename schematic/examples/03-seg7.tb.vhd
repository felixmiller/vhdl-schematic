-- Testbench: all 16 hex digits, 10 ns each
library ieee;
use ieee.std_logic_1164.all;
use ieee.numeric_std.all;

entity seg7_tb is
end entity;

architecture sim of seg7_tb is
  signal hex : std_logic_vector(3 downto 0);
  signal seg : std_logic_vector(6 downto 0);
begin
  dut : entity work.seg7 port map (hex => hex, seg => seg);

  process
  begin
    for i in 0 to 15 loop
      hex <= std_logic_vector(to_unsigned(i, 4));
      wait for 10 ns;
    end loop;
    assert seg = "1110001" report "F should light segments a, e, f, g" severity error;
    report "done";
    std.env.finish;
  end process;
end architecture;
