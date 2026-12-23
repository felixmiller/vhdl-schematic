-- Testbench: reset, then count with enable; max at 15, hold without enable
library ieee;
use ieee.std_logic_1164.all;

entity counter_tb is
end entity;

architecture sim of counter_tb is
  signal clk, rst, en, max : std_logic := '0';
  signal q                 : std_logic_vector(3 downto 0);
begin
  dut : entity work.counter port map (clk => clk, rst => rst, en => en, q => q, max => max);

  clk <= not clk after 5 ns;

  process
  begin
    rst <= '1';
    wait until rising_edge(clk);
    rst <= '0';
    en  <= '1';
    for i in 1 to 15 loop
      wait until rising_edge(clk);
    end loop;
    wait for 1 ns;
    assert q = "1111" and max = '1' report "counter should be at 15" severity error;
    en <= '0';
    wait for 30 ns;
    assert q = "1111" report "counter should hold without enable" severity error;
    en <= '1';
    wait for 50 ns;
    report "done, q = " & to_string(q);
    std.env.finish;
  end process;
end architecture;
